// 入口と、入口からの道。
// - 起動の入口は設定なしで探す: package.json の scripts と bin、Dockerfile の CMD・ENTRYPOINT、compose の command、cdk.json の app、
//   シェルスクリプトの node・tsx、new Worker(new URL(…)) で読み込むファイル。コマンドに書いた dist/〇〇.js は src/〇〇.ts も探す
// - profile の entries に合うファイル（URL を受けるファイル・ワーカーなど）も入口にする
// - 入口からの道: 今のファイルから使う側へ、近い順にさかのぼる（型だけの import は 3 段分に数える。interface の実装からは interface へ上がる）
// - 層のつながり: profile の layers の順に、近いファイル（使う側・使うもの）を並べる
import { posix } from "node:path";
import type { EntryHow, EntryInfo, EntryPaths, EntryStep } from "../../shared/types.ts";
import { ARCH_LAYERS, IAC_LAYER, compileLayout } from "../../shared/layout.ts";
import { isJsLike, outlineTs, type TsOutline } from "../../shared/syntax/outline.ts";
import type { Profile } from "../projects/profile.ts";
import type { Graph } from "./code-service.ts";
import type { Resolver } from "./resolve.ts";

const CODE = /\.(?:[cm]?[jt]sx?)$/;
const TEST = /\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)(__tests__|tests?|testing|fixtures?)\//;
const MAX_PATHS = 3;
const MAX_DEPTH = 8;
const TYPE_COST = 3;

type Ctx = { list: string[]; read: (p: string) => string | null; graph: Graph; resolver: Resolver; profile: Profile };

const lineAt = (text: string, idx: number) => text.slice(0, idx).split("\n").length;
const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

/** 起動の入口（ファイル → 動かし方） */
export function findStartups({ list, read }: Pick<Ctx, "list" | "read">): Map<string, EntryHow[]> {
  const exists = new Set(list);
  const hows = new Map<string, EntryHow[]>();
  const add = (f: string, h: EntryHow) => {
    const l = hows.get(f) ?? hows.set(f, []).get(f)!;
    if (!l.some((x) => x.label === h.label)) l.push(h);
  };
  /** コマンドに書いたファイルを、フォルダの中のコードのファイルにする（dist/x.js → src/x.ts も） */
  const toSrc = (dir: string, p: string): string | null => {
    const base = posix.normalize(posix.join(dir || ".", p)).replace(/^\.\//, "");
    const cands = [base, base.replace(/(^|\/)(dist|build|out|lib)\//, "$1src/"), base.replace(/(^|\/)(dist|build|out)\//, "$1")];
    for (const c of cands) {
      for (const x of [c, c.replace(/\.(m|c)?js$/, ".$1ts"), c.replace(/\.(m|c)?js$/, ".ts"), c.replace(/\.js$/, ".tsx")]) {
        if (exists.has(x) && CODE.test(x) && !x.includes("node_modules/")) return x;
      }
    }
    return null;
  };
  const filesIn = (dir: string, cmd: string): string[] => {
    const out = [...cmd.matchAll(/(?:^|[\s"'=])((?:\.{1,2}\/)?[\w@.-]+(?:\/[\w@.$-]+)*\.(?:[cm]?[jt]sx?))(?=[\s"',\]]|$)/g)].map((m) => toSrc(dir, m[1]!)).filter((x): x is string => !!x);
    // vite（vitest は除く）は、そのフォルダの index.html の <script type="module" src> から動き出す
    if (/(^|[\s&;])vite(\s+(?!build\b)|$)/.test(cmd)) {
      // vite.config の root（index.html の置き場所）も見る
      const cfg = list.find((f) => dirOf(f) === dir && /^vite\.config\.[cm]?[jt]s$/.test(f.split("/").at(-1)!));
      const root = posix.join(dir || ".", (cfg && read(cfg)?.match(/\broot:\s*["']([^"']+)["']/)?.[1]) || ".").replace(/^\.\/?/, "");
      const src = (read(posix.join(root || ".", "index.html").replace(/^\.\//, "")) ?? "").match(/<script[^>]*type="module"[^>]*src="\/?([^"]+)"/)?.[1];
      const f = src && (toSrc(root, src) ?? toSrc(posix.join(root || ".", "src"), src));
      if (f) out.push(f);
    }
    return out;
  };
  const pm = exists.has("pnpm-lock.yaml") ? "pnpm" : exists.has("yarn.lock") ? "yarn" : exists.has("bun.lockb") || exists.has("bun.lock") ? "bun" : "npm run";

  // package.json の scripts と bin
  type Script = { dir: string; name: string; cmd: string; file: string; line: number; targets: string[] };
  const scripts: Script[] = [];
  /** フォルダ → package.json の name（pnpm --filter 〇〇 で、ほかのパッケージを指すのに使う） */
  const pkgNames = new Map<string, string>();
  for (const pf of list.filter((f) => /(^|\/)package\.json$/.test(f) && !f.includes("node_modules/"))) {
    const text = read(pf) ?? "";
    let json: Record<string, unknown>;
    try {
      json = JSON.parse(text);
    } catch {
      continue;
    }
    const dir = dirOf(pf);
    const where = dir || "ルート";
    if (typeof json.name === "string") pkgNames.set(dir, json.name);
    for (const [name, cmd] of Object.entries((json.scripts as Record<string, unknown>) ?? {})) {
      if (typeof cmd !== "string") continue;
      const i = text.indexOf(`"${name}"`);
      const sc = { dir, name, cmd, file: pf, line: i < 0 ? 1 : lineAt(text, i), targets: filesIn(dir, cmd) };
      scripts.push(sc);
      for (const f of sc.targets) add(f, { label: `${pm} ${name}（${where}）`, file: pf, line: sc.line });
    }
    const bin = typeof json.bin === "string" ? { [String(json.name ?? "bin")]: json.bin } : ((json.bin as Record<string, unknown>) ?? {});
    for (const [name, p] of Object.entries(bin)) {
      const f = typeof p === "string" ? toSrc(dir, p) : null;
      const i = text.indexOf('"bin"');
      if (f) add(f, { label: `コマンド ${name}（package.json の bin）`, file: pf, line: i < 0 ? 1 : lineAt(text, i) });
    }
  }
  /** --filter の指定（名前・フォルダ・* の入った名前）が、そのフォルダのパッケージに当たるか */
  function pkgMatches(sel: string, dir: string): boolean {
    const raw = sel.replace(/^["']|["']$/g, "").replace(/^\{|\}$/g, "").replace(/\.{3}$|^\.{3}/g, "");
    if (raw.startsWith("./") || raw.startsWith("../")) return dir === raw.replace(/^\.\//, "").replace(/\/$/, "");
    const glob = new RegExp(`^${raw.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
    const name = pkgNames.get(dir);
    return (!!name && glob.test(name)) || (!!dir && (glob.test(dir) || glob.test(dir.split("/").pop()!)));
  }
  // 別のスクリプトを呼ぶ scripts（pnpm build → pnpm build:web など）は、呼ぶ側の名前でも出す
  for (const s of scripts) {
    for (const m of s.cmd.matchAll(/(?:pnpm|npm run|yarn|bun run)\s+(?:run\s+)?([\w:.-]+)/g)) {
      const t = scripts.find((x) => x.dir === s.dir && x.name === m[1] && x !== s);
      for (const f of t?.targets ?? []) add(f, { label: `${pm} ${s.name}（${s.dir || "ルート"}）`, file: s.file, line: s.line });
    }
    // ほかのパッケージの scripts を呼ぶもの（pnpm --filter api dev・pnpm -F api dev・yarn workspace api dev）
    const calls = [
      ...[...s.cmd.matchAll(/pnpm\s+(?:--filter[=\s]|-F\s*)\s*(\S+)\s+(?:run\s+)?([\w:.-]+)/g)].map((m) => [m[1]!, m[2]!] as const),
      ...[...s.cmd.matchAll(/yarn\s+workspace\s+(\S+)\s+(?:run\s+)?([\w:.-]+)/g)].map((m) => [m[1]!, m[2]!] as const),
    ];
    for (const [sel, name] of calls) {
      for (const t of scripts.filter((x) => x.name === name && x !== s && pkgMatches(sel, x.dir))) {
        for (const f of t.targets) add(f, { label: `${pm} ${s.name}（${s.dir || "ルート"}）`, file: s.file, line: s.line });
      }
    }
  }
  // Dockerfile の CMD・ENTRYPOINT（Dockerfile のあるフォルダから探す）
  for (const df of list.filter((f) => /(^|\/)Dockerfile[^/]*$|\.dockerfile$/i.test(f))) {
    let stage = "";
    (read(df) ?? "").split("\n").forEach((l, i) => {
      const fm = l.match(/^FROM\s+\S+\s+AS\s+([\w-]+)/i);
      if (fm) stage = fm[1]!;
      if (!/^(CMD|ENTRYPOINT)\s/i.test(l)) return;
      for (const f of filesIn(dirOf(df), l)) add(f, { label: `${df} の ${l.split(/\s/)[0]!.toUpperCase()}${stage ? `（${stage}）` : ""}`, file: df, line: i + 1 });
      for (const m of l.matchAll(/(?:pnpm|npm run|yarn)\s+(?:run\s+)?([\w:.-]+)/g)) {
        for (const t of scripts.filter((x) => x.name === m[1])) for (const f of t.targets) add(f, { label: `${df} の ${l.split(/\s/)[0]!.toUpperCase()}（${pm} ${m[1]}）`, file: df, line: i + 1 });
      }
    });
  }
  // compose の command
  for (const cf of list.filter((f) => /(^|\/)(compose|docker-compose)[^/]*\.ya?ml$/.test(f))) {
    let svc = "";
    (read(cf) ?? "").split("\n").forEach((l, i) => {
      const sm = l.match(/^ {2}([\w.-]+):\s*$/);
      if (sm) svc = sm[1]!;
      if (!/^\s+(command|entrypoint):/.test(l)) return;
      for (const f of filesIn(dirOf(cf), l)) add(f, { label: `compose の ${svc}`, file: cf, line: i + 1 });
      for (const m of l.matchAll(/(?:pnpm|npm run|yarn)\s+(?:run\s+)?([\w:.-]+)/g)) {
        for (const t of scripts.filter((x) => x.name === m[1])) for (const f of t.targets) add(f, { label: `compose の ${svc}（${pm} ${m[1]}）`, file: cf, line: i + 1 });
      }
    });
  }
  // AWS CDK の cdk.json の "app"（cdk synth・cdk deploy で動かすファイル）
  for (const cj of list.filter((f) => /(^|\/)cdk\.json$/.test(f))) {
    (read(cj) ?? "").split("\n").forEach((l, i) => {
      if (!/^\s*"app"\s*:/.test(l)) return;
      for (const f of filesIn(dirOf(cj), l.replace(/^\s*"app"\s*:/, ""))) add(f, { label: `cdk の app（cdk synth・deploy で動く。${cj}）`, file: cj, line: i + 1 });
    });
  }
  // シェルスクリプトの node・tsx・ts-node
  const pkgDirs = [...new Set(scripts.map((x) => x.dir))];
  for (const sh of list.filter((f) => /\.(sh|bash)$/.test(f))) {
    (read(sh) ?? "").split("\n").forEach((l, i) => {
      if (/^\s*#/.test(l)) return;
      for (const m of l.matchAll(/\b(?:node|tsx|ts-node|bun)\s+(?:--?\S+\s+)*([\w./$-]+\.[cm]?[jt]sx?)\b/g)) {
        const f = [dirOf(sh), "", ...pkgDirs].map((d) => toSrc(d, m[1]!)).find(Boolean);
        if (f) add(f, { label: `${sh.split("/").at(-1)} の ${m[0].split(/\s/)[0]}`, file: sh, line: i + 1 });
      }
    });
  }
  // 別のスレッド: new Worker(new URL("./x.js", import.meta.url)) と new Worker("./x.js")
  for (const f of list.filter((x) => CODE.test(x) && !TEST.test(x) && !x.includes("node_modules/"))) {
    const text = read(f) ?? "";
    if (!/new\s+(?:Shared)?Worker\(/.test(text)) continue;
    for (const m of text.matchAll(/new\s+(?:Shared)?Worker\(\s*(?:new\s+URL\(\s*)?["'](\.{1,2}\/[^"']+)["']/g)) {
      const t = toSrc(dirOf(f), m[1]!);
      if (t) add(t, { label: `別のスレッド（${f.split("/").at(-1)} の new Worker）`, file: f, line: lineAt(text, m.index!) });
    }
  }
  return hows;
}

/** 入口の一覧（起動の入口と、profile の entries に合うファイル） */
export function findEntries(ctx: Pick<Ctx, "list" | "read" | "profile">): Map<string, EntryInfo> {
  const out = new Map<string, EntryInfo>();
  for (const [path, hows] of findStartups(ctx)) out.set(path, { path, kind: "start", kindLabel: "起動の入口", hows });
  for (const e of ctx.profile.entries ?? []) {
    let r: RegExp;
    try {
      r = new RegExp(e.pattern);
    } catch {
      continue;
    }
    for (const f of ctx.list) if (r.test(f) && !out.has(f) && !TEST.test(f)) out.set(f, { path: f, kind: e.kind, kindLabel: e.label, hows: [] });
  }
  return out;
}

/** 入口から今のファイルまでの道と、層のつながり */
export function entryPaths(ctx: Ctx, entries: Map<string, EntryInfo>, path: string): EntryPaths {
  const { graph: g } = ctx;
  const ok = (f: string) => CODE.test(f) && !TEST.test(f) && !f.includes("node_modules/");
  type Prev = { from: string; via: "import" | "type" | "impl" };
  const ups = (f: string): [string, Prev["via"]][] => [
    ...[...(g.importers.get(f) ?? [])].map((x): [string, Prev["via"]] => [x, g.imports.get(x)?.get(f) ? "type" : "import"]),
    ...[...(g.ifaceOf.get(f) ?? [])].map((x): [string, Prev["via"]] => [x, "impl"]),
  ];
  /**
   * start から使う側へ、軽い順にたどる。stopAt があれば、そこに着いたら止める（別の道を探すとき）。
   * banned は通らないつながり（"使う側\n使われる側"）、avoid は通らないファイル
   */
  const search = (start: string, stopAt: string | null, banned?: Set<string>, avoid?: Set<string>) => {
    const prev = new Map<string, Prev | null>([[start, null]]);
    const cost = new Map<string, number>([[start, 0]]);
    const done = new Set<string>();
    const found: string[] = [];
    const queue: [number, string, number][] = [[0, start, 0]];
    while (queue.length && (stopAt ? !done.has(stopAt) : found.length < MAX_PATHS)) {
      let bi = 0;
      for (let i = 1; i < queue.length; i++) if (queue[i]![0] < queue[bi]![0]) bi = i;
      const [c, f, d] = queue.splice(bi, 1)[0]!;
      if (done.has(f) || c > cost.get(f)!) continue;
      done.add(f);
      if (f !== start && entries.has(f)) {
        found.push(f);
        continue;
      }
      if (d >= MAX_DEPTH) continue;
      for (const [n, via] of ups(f)) {
        if (done.has(n) || !ok(n) || banned?.has(`${n}\n${f}`) || avoid?.has(n)) continue;
        // interface を実装したクラスは、interface を使う側ではない
        if (via !== "impl" && g.ifaceOf.get(n)?.has(f)) continue;
        const nc = c + (via === "type" ? TYPE_COST : 1);
        if (cost.has(n) && cost.get(n)! <= nc) continue;
        cost.set(n, nc);
        prev.set(n, { from: f, via });
        queue.push([nc, n, d + 1]);
      }
    }
    return { prev, cost, done, found };
  };
  const { prev, cost, found } = search(path, null);
  /** 入口 top から start までの段（入口 → 今のファイルの順）。via は下の段に付ける */
  type Raw = { path: string; via: Prev["via"] | null };
  const chainOf = (pv: Map<string, Prev | null>, top: string): Raw[] => {
    const out: Raw[] = [];
    for (let f: string | undefined = top; f; f = pv.get(f)?.from) out.push({ path: f, via: null });
    for (let i = 0; i < out.length - 1; i++) out[i + 1]!.via = pv.get(out[i]!.path)?.via ?? "import";
    return out;
  };
  const stepCost = (x: Raw) => (x.via === "type" ? TYPE_COST : x.via ? 1 : 0);
  /**
   * 同じ入口からの別の道（2 本まで）。近い順に k 本の道を探す決まったやり方（Yen の方法）で探す:
   * 見つけた道の途中の各段から、入口までを探し直す。その段より下（今のファイルの側）は同じ道を使い、
   * 同じ下の部分を持つ見つけた道が次に通るつながりは通らない。下の部分のファイルも通らない（輪にしない）。
   * いちばん近い道より、型だけの段 1 つ分を超えて遠いものは出さない。ほかの道に寄り道を足しただけの道も出さない
   */
  const altsOf = (top: string): Raw[][] => {
    const best = chainOf(prev, top);
    const limit = cost.get(top)! + TYPE_COST;
    const up = (ch: Raw[]) => ch.map((x) => x.path).reverse(); // 今のファイル → 入口
    const within = (a: string[], b: string[]) => {
      let j = 0;
      for (const x of b) if (x === a[j]) j++;
      return j === a.length;
    };
    const foundPaths = [best];
    const seen = new Set([up(best).join("\n")]);
    const cands: { c: number; n: number; steps: Raw[] }[] = [];
    const out: Raw[][] = [];
    let n = 0;
    let last = best;
    for (let guard = 0; out.length < 2 && guard < 20; guard++) {
      const lu = up(last);
      for (let i = 0; i < lu.length - 1; i++) {
        const root = lu.slice(0, i + 1);
        const banned = new Set<string>();
        for (const ch of foundPaths) {
          const u = up(ch);
          if (root.every((x, j) => u[j] === x) && u[i + 1]) banned.add(`${u[i + 1]}\n${u[i]}`);
        }
        const r = search(lu[i]!, top, banned, new Set(root.slice(0, -1)));
        if (!r.done.has(top)) continue;
        const tail = last.slice(lu.length - i).map((x) => ({ ...x }));
        const ch = [...chainOf(r.prev, top), ...tail];
        const k = up(ch).join("\n");
        if (seen.has(k)) continue;
        seen.add(k);
        cands.push({ c: r.cost.get(top)! + tail.reduce((m, x) => m + stepCost(x), 0), n: n++, steps: ch });
      }
      cands.sort((p, q) => p.c - q.c || p.n - q.n);
      const next = cands.shift();
      if (!next || next.c > limit) break;
      foundPaths.push(next.steps);
      last = next.steps;
      const ps = next.steps.map((x) => x.path);
      if (foundPaths.slice(0, -1).some((k) => within(k.map((x) => x.path), ps))) continue;
      out.push(next.steps);
    }
    return out;
  };
  // 道の段と、前の段が使っている関数（import した名前と、その定義の行）
  const outlines = new Map<string, TsOutline | null>();
  const outline = (f: string) => {
    if (!outlines.has(f)) {
      const t = isJsLike(f) ? ctx.read(f) : null;
      outlines.set(f, t === null ? null : outlineTs(f, t));
    }
    return outlines.get(f)!;
  };
  const callsOf = (a: string, b: string, via: Prev["via"]): EntryStep["calls"] => {
    if (via === "impl") return [];
    const oa = outline(a);
    const ob = outline(b);
    if (!oa || !ob) return [];
    const names = new Set<string>();
    for (const im of oa.imports) {
      if (ctx.resolver.resolve(a, im.spec) !== b) continue;
      for (const n of im.names) if (via === "type" || !im.typeNames.includes(n)) names.add(n.replace(/^\* as /, ""));
    }
    const text = ctx.read(a) ?? "";
    const esc = (n: string) => n.replace(/[$]/g, "\\$");
    // 呼んでいるか（名前( ・名前< ・new 名前 ・名前.メソッド( ）。呼ばずに値として使うもの（定数など）は () を付けない
    const called = (n: string) => new RegExp(`(?:\\bnew\\s+${esc(n)}\\b|\\b${esc(n)}\\s*(?:[(<]|\\.\\w+\\s*\\())`).test(text);
    return [...names].slice(0, 4).map((n) => ({ name: n, line: ob.decls.find((x) => x.name === n)?.line ?? 1, call: called(n) }));
  };
  // 段に、前の段が使っている関数を付ける
  const withCalls = (raw: Raw[]): EntryStep[] =>
    raw.map((x, i) => {
      const up = raw[i - 1];
      return { path: x.path, via: x.via, calls: up && x.via ? callsOf(up.path, x.path, x.via) : [] };
    });
  const paths = found.map((e) => {
    const alts = altsOf(e).map(withCalls);
    return { entry: entries.get(e)!, steps: withCalls(chainOf(prev, e)), ...(alts.length ? { alts } : {}) };
  });
  const chain = layerChain(ctx, entries, path);
  return { entry: entries.get(path) ?? null, paths, ...chain };
}

/**
 * 層のつながり: 今のファイルから、使うもの（下）と使う側（上）へ 4 段まで。層に当たるファイルだけを、層の順に。
 * 層は profile の layers。無ければ、よくある層の名前（ARCH_LAYERS。routes・services・domain・infrastructure など）
 */
function layerChain(ctx: Ctx, entries: Map<string, EntryInfo>, path: string): Pick<EntryPaths, "layerChain" | "hereRole" | "assembly"> {
  const builtin = !ctx.profile.layers?.length;
  const own = builtin ? ARCH_LAYERS : ctx.profile.layers!;
  // 役目の印: interface（実装がある）・実装（interface がある）・ルートの定義（URL を受けるファイル）
  const roleOf = (f: string) =>
    ctx.graph.impls.get(f)?.size ? "interface（約束）" : ctx.graph.ifaceOf.get(f)?.size ? "実装" : entries.get(f)?.kind === "api" ? "ルートの定義" : undefined;
  const layout = compileLayout({ layers: own });
  // クラウドの設定（IaC）は層に入れない（infra/ がアプリの infrastructure 層に当たらないように）
  const iac = new RegExp(IAC_LAYER.pattern);
  const rankOf = (f: string) => (builtin && iac.test(f) ? -1 : layout.layerOf(f) ? layout.layerRank(f) : -1);
  const here = rankOf(path);
  if (here < 0 || here >= own.length) return { layerChain: [] };
  const g = ctx.graph;
  const dist = new Map<string, { d: number; dir: "up" | "down" }>();
  const walk = (dir: "up" | "down") => {
    const q: [string, number][] = [[path, 0]];
    const seen = new Set([path]);
    while (q.length) {
      const [f, d] = q.shift()!;
      if (d >= 4) continue;
      const next = dir === "down" ? [...(g.imports.get(f)?.keys() ?? []), ...(g.impls.get(f) ?? [])] : [...(g.importers.get(f) ?? []), ...(g.ifaceOf.get(f) ?? [])];
      for (const n of next) {
        if (seen.has(n) || TEST.test(n)) continue;
        seen.add(n);
        const r = rankOf(n);
        if (r < 0 || r >= own.length) continue;
        if (!dist.has(n) || dist.get(n)!.d > d + 1) dist.set(n, { d: d + 1, dir });
        q.push([n, d + 1]);
      }
    }
  };
  walk("down");
  walk("up");
  const cols: EntryPaths["layerChain"] = [];
  // 当たった層の、最初から最後までを並べる（間の空の層も「—」で出す）
  const used = [here, ...[...dist.keys()].map(rankOf)].filter((r) => r >= 0 && r < own.length);
  const lo = Math.min(...used);
  const hi = Math.max(...used);
  own.forEach((l, i) => {
    if (i < lo || i > hi) return;
    // よくある層の名前のときは、当たるファイルの無い層を出さない（そのリポジトリに無い層が「—」で並ばないように）
    if (builtin && i !== here && ![...dist.keys()].some((f) => rankOf(f) === i)) return;
    const items = [...dist]
      .filter(([f]) => rankOf(f) === i)
      .sort((a, b) => a[1].d - b[1].d || a[0].localeCompare(b[0]))
      .map(([f, v]) => ({ path: f, dir: v.dir, ...(roleOf(f) ? { role: roleOf(f) } : {}) }));
    cols.push({ name: l.name, color: l.color ?? "other", desc: l.desc, here: i === here, items });
  });
  // 組み立て役: このファイルと並べたファイルを import している、profile の assembly に合うファイル
  const asmRe = (ctx.profile.assembly ?? []).flatMap((s) => {
    try {
      return [new RegExp(s)];
    } catch {
      return [];
    }
  });
  const assembly = new Set<string>();
  if (asmRe.length) for (const f of [path, ...dist.keys()]) for (const u of g.importers.get(f) ?? []) if (asmRe.some((r) => r.test(u))) assembly.add(u);
  return { layerChain: cols, ...(roleOf(path) ? { hereRole: roleOf(path) } : {}), ...(assembly.size ? { assembly: [...assembly].sort().slice(0, 3) } : {}) };
}
