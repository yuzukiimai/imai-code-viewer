// データの流れ（import の外のつながり）: 同じ名前（イベント名・通知のチャンネルなど）で結ばれた「送る側」と「受け取る側」を集める。
// - 書き方は正規表現で見つける。かっこの中が名前（かっこが何組かあれば、最初に当たったもの）。(?<lit1>…) のように lit で始まる名前付きのかっこは、文字そのままの名前
// - 名前が定数（CHANNEL・EVENTS.done）なら、その値（"jobs"・"done"）に直す。送る側が定数、受け取る側が文字で書いていても結べる
// - 本体によくある書き方を持つ（DB の通知・publish/subscribe・SSE・emit/on）。これは両方の側が見つかったものだけ出す
// - profile の signals で足す・置き換える（kind が同じなら置き換え）。profile のものは片方だけでも出す
// - upTo（正規表現）があれば、送る・受け取るファイルから使う側へさかのぼり、合うファイル（service・ワーカーなど）を送る側・受け取る側にする
import { hubUsers } from "./import-names.ts";
import type { SignalInfo, SignalSite } from "../../shared/types.ts";
import type { Profile, SignalRule } from "../projects/profile.ts";
import type { Graph } from "./code-service.ts";

const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte)$/;
const TEST = /\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)(__tests__|tests?|testing|fixtures?)\//;
const MAX_TEXT = 512 * 1024;
/** 名前の書き方: 文字（"x"・'x'・`x`）か、定数（X・X.y） */
const NAME = `["'\`][\\w:.\\-/]+["'\`]|[A-Za-z_$][\\w$]*(?:\\.[\\w$]+)?`;
/** emit・on でよく使う、流れではない名前（ストリーム・ソケットの決まりのもの） */
const COMMON_EVENTS = new Set(["error", "close", "end", "data", "message", "open", "exit", "finish", "ready", "connect", "connection", "disconnect", "drain", "line", "readable", "change", "click", "load", "abort", "timeout", "response", "request"]);

export const BUILTIN_SIGNALS: SignalRule[] = [
  {
    kind: "db-notify",
    label: "DB の通知",
    send: `pg_notify\\(\\s*(?:\\$\\{\\s*([\\w$.]+)\\s*\\}|'(?<lit1>[\\w.-]+)')|\\bNOTIFY\\s+(?:\\$\\{\\s*([\\w$.]+)\\s*\\}|"?(?<lit2>\\w+)"?)`,
    receive: `\\bLISTEN\\s+(?:\\$\\{\\s*([\\w$.]+)\\s*\\}|"?(?<lit1>\\w+)"?)|\\.listen\\(\\s*(${NAME})`,
  },
  { kind: "pubsub", label: "publish・subscribe", send: `\\.publish\\(\\s*(${NAME})\\s*,`, receive: `\\.(?:p?subscribe)\\(\\s*(${NAME})\\s*[,)]` },
  {
    kind: "sse",
    label: "SSE のイベント",
    send: `writeSSE\\(\\s*\\{[^}]*?\\bevent:\\s*(${NAME})|\\bevent:\\s*\\$\\{\\s*([\\w$.]+)\\s*\\}\\\\n|["'\`]event:\\s*([\\w.-]+)\\\\n`,
    receive: `\\.addEventListener\\(\\s*(${NAME})\\s*,`,
  },
  { kind: "event", label: "イベント（emit・on）", send: `\\.emit\\(\\s*(${NAME})\\s*[,)]`, receive: `\\.(?:on|once|addListener)\\(\\s*(${NAME})\\s*,` },
];

type Ctx = { list: string[]; read: (p: string) => string | null; graph: Graph; profile: Profile };

const lineAt = (text: string, idx: number) => text.slice(0, idx).split("\n").length;
const tryRe = (p: string | undefined, flags = "g") => {
  try {
    return p ? new RegExp(p, flags) : null;
  } catch {
    return null;
  }
};

/** 定数の値の表（const X = "v"・const X = { y: "v" }） */
function constTable(texts: Map<string, string>) {
  const plain = new Map<string, string>();
  const obj = new Map<string, Map<string, string>>();
  for (const t of texts.values()) {
    for (const m of t.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*["'`]([^"'`$\n]+)["'`]/g)) if (!plain.has(m[1]!)) plain.set(m[1]!, m[2]!);
    for (const m of t.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*\{([^{}]*)\}/g)) {
      const props = new Map([...m[2]!.matchAll(/["']?([\w$]+)["']?\s*:\s*["'`]([^"'`$\n]+)["'`]/g)].map((x) => [x[1]!, x[2]!]));
      if (props.size && !obj.has(m[1]!)) obj.set(m[1]!, props);
    }
  }
  return (raw: string): string | null => {
    const s = raw.trim();
    if (/^["'`]/.test(s)) return s.slice(1, -1);
    const [a, b] = s.split(".");
    if (b) return obj.get(a!)?.get(b) ?? null;
    return plain.get(a!) ?? null;
  };
}

export function readSignals({ list, read, graph, profile }: Ctx): SignalInfo[] {
  const own = profile.signals ?? [];
  const rules = [...BUILTIN_SIGNALS.filter((b) => !own.some((o) => o.kind === b.kind)), ...own];
  const texts = new Map<string, string>();
  for (const f of list) {
    if (!CODE.test(f) || TEST.test(f) || f.includes("node_modules/")) continue;
    const t = read(f);
    if (t !== null && t.length <= MAX_TEXT) texts.set(f, t);
  }
  const valueOf = constTable(texts);
  const out: SignalInfo[] = [];
  for (const rule of rules) {
    const builtin = BUILTIN_SIGNALS.includes(rule);
    const sendRe = tryRe(rule.send);
    const recvRe = tryRe(rule.receive);
    const only = tryRe(rule.files, "");
    const byName = new Map<string, { sends: SignalSite[]; receives: SignalSite[] }>();
    const collect = (re: RegExp | null, side: "sends" | "receives") => {
      if (!re) return;
      for (const [f, t] of texts) {
        if (only && !only.test(f)) continue;
        for (const m of t.matchAll(re)) {
          const raw = m.slice(1).find((x) => x !== undefined) ?? m[0];
          // lit で始まる名前付きのかっこは、文字そのままの名前。profile の決まりでは、定数の値が無ければ、書いたままを名前にする
          const lit = Object.entries(m.groups ?? {}).find(([k, v]) => k.startsWith("lit") && v !== undefined)?.[1];
          const name = lit ?? valueOf(raw) ?? (builtin ? null : raw.replace(/^["'`]|["'`]$/g, ""));
          if (!name) continue;
          if (rule.kind === "event" && COMMON_EVENTS.has(name)) continue;
          const e = byName.get(name) ?? byName.set(name, { sends: [], receives: [] }).get(name)!;
          const line = lineAt(t, m.index!);
          if (!e[side].some((x) => x.file === f && x.line === line)) e[side].push({ file: f, line, text: m[0].slice(0, 80) });
        }
      }
    };
    collect(sendRe, "sends");
    collect(recvRe, "receives");
    const upTo = tryRe(rule.upTo, "");
    // さかのぼるときに通らないファイル（rule.stop と、組み立て役。全部につながっているので、通ると関係の無いものまで拾う）
    const stops = [rule.stop, ...(profile.assembly ?? [])].map((x) => tryRe(x, "")).filter((x): x is RegExp => !!x);
    const isStop = (f: string) => stops.some((r) => r.test(f));
    // interface のファイル → メソッドの名前。interface から使う側へ上がるときは、そのメソッドを呼んでいるファイルだけにする
    //   （受け取って次へ渡すだけのファイルは、送る側・受け取る側ではない）
    const methods = new Map<string, string[]>();
    const calls = (user: string, iface: string) => {
      if (!methods.has(iface)) methods.set(iface, [...(read(iface) ?? "").matchAll(/^\s*(?:readonly\s+)?([A-Za-z_$][\w$]*)\s*\??\s*(?:<[^>]*>)?\s*(?:\(|:\s*\()/gm)].map((m) => m[1]!).filter((n) => !/^(constructor|if|for|while|switch|return|function)$/.test(n)));
      const ms = methods.get(iface)!;
      if (!ms.length) return true;
      const t = read(user) ?? "";
      return ms.some((m) => new RegExp(`\\.\\s*${m.replace(/\$/g, "\\$")}\\s*\\(`).test(t));
    };
    // 越えないファイルが、まとめ役（多くの部品を 1 つの型にまとめる）なら、それを通した使い方（tx.x.notify(…)）でさかのぼる
    const hub = upTo ? hubUsers(list.filter(isStop), graph, read) : new Map<string, Set<string>>();
    const climb = (sites: SignalSite[]) => [...new Set(sites.flatMap((s) => (upTo ? usersUp(graph, s.file, upTo, isStop, hub, calls) : [s.file])))].sort();
    for (const [name, e] of [...byName].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (builtin ? !e.sends.length || !e.receives.length : !e.sends.length && !e.receives.length) continue;
      // 同じファイルが送って受け取るだけ（中で回しているだけ）のものは、流れにしない
      if (builtin && e.sends.every((s) => e.receives.some((r) => r.file === s.file)) && e.receives.every((r) => e.sends.some((s) => s.file === r.file))) continue;
      out.push({
        id: `${rule.kind}:${name}`,
        kind: rule.kind,
        kindLabel: rule.label,
        name,
        label: `${rule.label} ${name}`,
        sends: e.sends,
        receives: e.receives,
        senders: climb(e.sends),
        receivers: climb(e.receives),
      });
    }
  }
  return out;
}

/** 使う側へさかのぼり、合うファイルを集める（当たったら、その先へは行かない）。1 つも当たらなければ、元のファイル */
function usersUp(g: Graph, start: string, ok: RegExp, skip: (f: string) => boolean, hub: Map<string, Set<string>>, calls: (user: string, iface: string) => boolean, depth = 5): string[] {
  if (ok.test(start)) return [start];
  const out = new Set<string>();
  const seen = new Set([start]);
  const q: [string, number][] = [[start, 0]];
  while (q.length) {
    const [f, d] = q.shift()!;
    if (d >= depth) continue;
    const users = [...(g.importers.get(f) ?? [])].filter((n) => !g.impls.has(f) || calls(n, f));
    for (const n of [...users, ...(g.ifaceOf.get(f) ?? []), ...(hub.get(f) ?? [])]) {
      if (seen.has(n) || TEST.test(n) || skip(n)) continue;
      seen.add(n);
      if (ok.test(n)) out.add(n);
      else q.push([n, d + 1]);
    }
  }
  return out.size ? [...out] : [start];
}

