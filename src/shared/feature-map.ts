// 機能の地図。mermaid の文字と、箱を押したときの行き先を作る。
// - 1 つの機能の地図: 読む順の区切り（置き場所）ごとに 1 つの箱。区切りどうしを import のつながりで結び、
//   画面 → URL を受けるファイル（HTTP）、テーブル、データの流れと、その相手の機能を足す
// - つないだ地図: 全部の機能を 1 枚に。機能ごとの枠の中に区切りの箱を置き、機能をまたぐ線（HTTP・テーブル・データの流れ・import）を引く。
//   ファイルが何個の機能に入っていても、箱は 1 つ（先に描いた機能のもの）。lite は起動の入口から出る import の線を省く
import type { FeatureInfo, Handoff, MapData, ReadersResult, SignalInfo } from "./types.ts";

/** 機能の読む順の、入口の節の名前（機能のフォルダの中で、ほかから使われていないファイル） */
export const START_SEC = "ここから読む（機能の入口）";

/** 箱を押したときの行き先 */
export type MapTarget = { kind: "files"; files: string[] } | { kind: "feature"; id: string } | { kind: "line"; file: string; line: number };
export type MapSrc = { src: string; targets: Record<string, MapTarget>; boxes: number; edges: number };

export type MapInput = {
  features: FeatureInfo[];
  data: MapData;
  readers: ReadersResult | null;
  signals: SignalInfo[];
  /** 区切りの箱の色（entry・work・rule・data・view・other・start） */
  colorOf: (sec: string, files: string[]) => string;
  /** 変わったファイル（太い橙の枠） */
  changed: Set<string>;
  /** 区切りの層の大まかな呼び名（「presentation 層」など。箱に〈〉で出す） */
  archOf?: (sec: string, files: string[]) => string | undefined;
  /** ファイルの入っているパッケージ（web・api など）。1 つの機能の地図で、パッケージごとに枠で分ける */
  frameOf?: (file: string) => string | undefined;
};

/** mermaid の文字の中で意味を持つ文字を、文字の参照に直す */
export const mmText = (t: string) => String(t).replace(/[#"<>&]/g, (c) => ({ "#": "#35;", '"': "#quot;", "<": "#lt;", ">": "#gt;", "&": "#amp;" })[c]!);
const isExample = (sec: string) => sec.startsWith("実例");
const base = (f: string) => f.split("/").at(-1) ?? f;
const codeTag = (s: string) => (s ? `<br/><small>${mmText(s)}</small>` : "");
const RANK = { type: 1, impl: 2, import: 3 } as const;
type LinkKind = keyof typeof RANK;

export const MAP_CLASSDEFS = [
  "  classDef entry fill:#1d3540,stroke:#8be9fd,color:#f8f8f2",
  "  classDef work fill:#1e3a28,stroke:#50fa7b,color:#f8f8f2",
  "  classDef rule fill:#2f2642,stroke:#bd93f9,color:#f8f8f2",
  "  classDef data fill:#3a3a24,stroke:#f1fa8c,color:#f8f8f2",
  "  classDef view fill:#33343f,stroke:#f8f8f2,color:#f8f8f2",
  "  classDef other fill:#21222c,stroke:#6272a4,color:#f8f8f2",
  "  classDef start fill:#2a2c38,stroke:#6272a4,color:#f8f8f2",
  "  classDef how fill:#21222c,stroke:#50fa7b,color:#50fa7b",
  "  classDef chg fill:#21222c,stroke:#ffb86c,stroke-width:4px,color:#f8f8f2",
  "  classDef table fill:#21222c,stroke:#ff79c6,color:#ff79c6",
  "  classDef flow fill:#21222c,stroke:#8be9fd,stroke-dasharray:2 2,color:#8be9fd",
  "  classDef peer fill:#21222c,stroke:#ffb86c,color:#ffb86c",
];

/** 線を集め、最後に linkStyle（interface ⇄ 実装は紫、データの流れは水色）を付ける */
function edgeList() {
  const list: string[] = [];
  const styles: string[] = [];
  const seen = new Set<string>();
  return {
    add(a: string, b: string, how: "solid" | "dot" | "thick", label: string, color?: string) {
      const key = `${a}>${b}>${label}`;
      if (seen.has(key)) return;
      seen.add(key);
      const arrow = how === "thick" ? "==>" : how === "dot" ? "-.->" : "-->";
      if (color) styles.push(`  linkStyle ${list.length} stroke:${color}`);
      list.push(`  ${a} ${arrow}|"${label}"| ${b}`);
    },
    lines: () => [...list, ...styles],
    get count() {
      return list.length;
    },
  };
}

const OP_ORDER = ["読む", "足す", "書き換える", "消す"];
/** テーブルへの線の文字: 「テーブルを読む・書き換える」など（分からなければ「テーブルを使う」） */
function tableLabel(ops: Set<string>): string {
  const xs = OP_ORDER.filter((o) => ops.has(o));
  return xs.length ? `テーブルを${xs.join("・")}` : "テーブルを使う";
}
/** 箱ごと・テーブルごとに読み書きをまとめる */
function tableOps(uses: MapData["tableUses"], boxOf: (file: string) => string | undefined): Map<string, { box: string; table: string; ops: Set<string> }> {
  const m = new Map<string, { box: string; table: string; ops: Set<string> }>();
  for (const [file, table, ops] of uses) {
    const box = boxOf(file);
    if (!box) continue;
    const k = `${box}\n${table}`;
    const e = m.get(k) ?? { box, table, ops: new Set<string>() };
    for (const o of ops ?? []) e.ops.add(o);
    m.set(k, e);
  }
  return m;
}

const linkLine = (k: LinkKind): [how: "solid" | "dot", label: string, color?: string] =>
  k === "import" ? ["solid", `import して使う${codeTag("import")}`] : k === "type" ? ["dot", `型を使う${codeTag("import type")}`] : ["dot", `中身（実装）はこちら${codeTag("implements")}`, "#bd93f9"];

/** 区切りの箱の中身（名前・数・層の呼び名・ファイル名）。変わったファイルがあれば太い橙の枠 */
function secBox(sec: string, files: string[], cls: string, changed: Set<string>, max = 3, arch?: string) {
  const names = files.slice(0, max).map(base).join("・") + (files.length > max ? "…" : "");
  const chg = files.filter((f) => changed.has(f)).length;
  return `["<b>${mmText(sec)}</b>（${files.length}）${arch ? `<br/><small>〈${mmText(arch)}〉</small>` : ""}<br/><small>${mmText(names)}</small>${chg ? `<br/><small>変更 ${chg}</small>` : ""}"]:::${chg ? "chg" : cls}`;
}

/**
 * 起動の入口の地図: 動かすコマンド（緑）→ 入口のファイル → 組み立て役（import の向き）→
 * 登録する URL・画面（橙の六角形。押すとその URL を受ける機能・その画面で絞る）
 */
function startMapSrc(f: FeatureInfo, inp: MapInput): MapSrc {
  const sx = f.start!;
  const lines = ["flowchart LR"];
  const targets: Record<string, MapTarget> = {};
  const E = edgeList();
  const id = new Map(sx.chain.map((c, i) => [c.path, `c${i}`]));
  sx.chain.forEach((c, i) => {
    const chg = inp.changed.has(c.path);
    lines.push(`  c${i}["<b>${mmText(base(c.path))}</b><br/><small>〈組み立て役〉</small>${c.role ? `<br/><small>${mmText(c.role)}</small>` : ""}${chg ? "<br/><small>変更あり</small>" : ""}"]:::${chg ? "chg" : "start"}`);
    targets[`c${i}`] = { kind: "files", files: [c.path] };
  });
  sx.hows.slice(0, 6).forEach((h, i) => {
    lines.push(`  h${i}(["${mmText(h.label)}"]):::how`);
    targets[`h${i}`] = { kind: "line", file: h.file, line: h.line };
    if (sx.chain.length) E.add(`h${i}`, "c0", "solid", "このコマンドで動かす");
  });
  for (const [a, b, k] of inp.data.edges) {
    const ia = id.get(a);
    const ib = id.get(b);
    if (!ia || !ib || ia === ib) continue;
    if (k === "import") E.add(ia, ib, "solid", `import して組み立てる${codeTag("import")}`);
    else if (k === "type") E.add(ia, ib, "dot", `型を使う${codeTag("import type")}`);
  }
  sx.mounts.forEach((m, i) => {
    const from = id.get(m.at);
    if (!from) return;
    // 機能が無ければ、受けるファイルの場所（routes/x/handler.ts → x/handler.ts）
    const name = m.feature ? (inp.features.find((x) => x.id === m.feature)?.name ?? base(m.file)) : m.file.split("/").slice(-2).join("/");
    if (m.screen) {
      // 画面: URL と画面のファイル。押すとその画面の機能で絞る
      lines.push(`  m${i}{{"${mmText(m.prefix || "/")}<br/><small>〈画面〉${mmText(base(m.file))}</small>"}}:::peer`);
      targets[`m${i}`] = m.feature ? { kind: "feature", id: m.feature } : { kind: "files", files: [m.file] };
      E.add(from, `m${i}`, "solid", "画面を登録（ファイルの場所で URL が決まる）");
      return;
    }
    lines.push(`  m${i}{{"${mmText(m.prefix || "/")}<br/><small>${mmText(name)}</small>"}}:::peer`);
    targets[`m${i}`] = m.feature ? { kind: "feature", id: m.feature } : { kind: "files", files: [m.file] };
    E.add(from, `m${i}`, "solid", `URL を登録${codeTag("app.route(URL, …)")}`);
  });
  const count = E.count;
  lines.push(...E.lines(), ...MAP_CLASSDEFS);
  return { src: lines.join("\n"), targets, boxes: Object.keys(targets).length, edges: count };
}

/** 画面などが呼んでいる URL → URL を受けるファイル（[呼ぶファイル, 受けるファイル, SSE か]） */
function httpLinks(rd: ReadersResult | null): [string, string, boolean][] {
  if (!rd) return [];
  const out: [string, string, boolean][] = [];
  for (const [from, calls] of Object.entries(rd.calls)) {
    for (const c of calls) for (const r of rd.routes.filter((x) => x.method === c.method && x.url === c.url)) out.push([from, r.file, r.kind === "SSE"]);
  }
  return out;
}

const httpLabel = (sse: boolean) => (sse ? `SSE でつなぎ、届くのを待つ${codeTag("EventSource")}` : `HTTP で呼ぶ${codeTag("fetch・client.….$get など")}`);
const sendFiles = (x: SignalInfo) => [...new Set([...x.senders, ...x.sends.map((s) => s.file)])];
const recvFiles = (x: SignalInfo) => [...new Set([...x.receivers, ...x.receives.map((s) => s.file)])];

/** 組み立て役がつなぐ所の箱（六角形。押すとその行へ）と線: ファイルの箱 → 組み立て役 → 機能の入口の箱。小さい字は、その文で呼んでいるメソッド */
function handoffLines(h: Handoff, id: string, from: string, tos: string[], E: ReturnType<typeof edgeList>): string {
  const first = h.calls[0] ? `.${h.calls[0]}(…)` : "";
  const last = h.calls.length > 1 ? `.${h.calls.at(-1)}(…)` : "";
  E.add(from, id, "dot", `組み立て役が使う${codeTag(first)}`, "#ffb86c");
  for (const b of tos) E.add(id, b, "dot", `受け取ったものを渡す${codeTag(last)}`, "#ffb86c");
  return `  ${id}{{"${mmText(base(h.via))}<br/><small>〈組み立て役〉${h.line} 行目でつなぐ</small>"}}:::other`;
}

/** 1 つの機能の地図 */
export function featureMapSrc(f: FeatureInfo, inp: MapInput): MapSrc {
  if (f.kind === "start" && f.start?.chain.length) return startMapSrc(f, inp);
  const lines = ["flowchart LR"];
  const targets: Record<string, MapTarget> = {};
  const E = edgeList();
  let n = 0;
  // 区切り（テストは除く）
  const secs: { sec: string; files: string[] }[] = [];
  for (const o of f.order) {
    if (isExample(o.sec)) continue;
    let x = secs.find((y) => y.sec === o.sec);
    if (!x) secs.push((x = { sec: o.sec, files: [] }));
    x.files.push(o.path);
  }
  const sid = new Map(secs.map((x, i) => [x.sec, `s${i}`]));
  const secOf = (file: string) => {
    const o = f.order.find((y) => y.path === file && !isExample(y.sec));
    return o ? sid.get(o.sec) : undefined;
  };
  // パッケージ（web・api など）が 2 つ以上なら、枠で分ける
  const frameOfSec = (x: { files: string[] }) => inp.frameOf?.(x.files[0] ?? "");
  const frames = [...new Set(secs.map(frameOfSec))];
  const framed = frames.length > 1 && frames.every(Boolean);
  for (const fr of framed ? frames : [undefined]) {
    if (fr) lines.push(`  subgraph P_${fr.replace(/\W/g, "_")}["${mmText(fr)}"]`);
    for (const x of secs.filter((y) => !fr || frameOfSec(y) === fr)) {
      const id = sid.get(x.sec)!;
      lines.push(`  ${fr ? "  " : ""}${id}${secBox(x.sec, x.files, inp.colorOf(x.sec, x.files), inp.changed, 3, inp.archOf?.(x.sec, x.files))}`);
      targets[id] = { kind: "files", files: x.files };
    }
    if (fr) lines.push("  end");
  }
  // 起動の入口: 動かすコマンド → 入口のファイル
  if (f.kind === "start") {
    const entry = f.order[0]?.path;
    const st = inp.data.starts.find((x) => x.path === entry);
    const to = entry ? secOf(entry) : undefined;
    st?.hows.slice(0, 6).forEach((h, i) => {
      const id = `h${i}`;
      lines.push(`  ${id}(["${mmText(h.label)}"]):::how`);
      targets[id] = { kind: "line", file: h.file, line: h.line };
      if (to) E.add(id, to, "solid", "このコマンドで動かす");
    });
  }
  // 区切りどうし（いちばん強いつながりを 1 本）
  const files = new Set(f.files);
  const best = new Map<string, LinkKind>();
  for (const [a, b, k] of inp.data.edges) {
    if (!files.has(a) || !files.has(b)) continue;
    const sa = secOf(a);
    const sb = secOf(b);
    if (!sa || !sb || sa === sb) continue;
    const key = `${sa} ${sb}`;
    if (!best.has(key) || RANK[k] > RANK[best.get(key)!]) best.set(key, k);
  }
  for (const [key, k] of best) {
    const [a, b] = key.split(" ");
    E.add(a!, b!, ...linkLine(k));
  }
  // ほかの機能の箱（六角形。押すとその機能へ）
  const peers = new Map<string, string>();
  const peer = (o: FeatureInfo) => {
    let id = peers.get(o.id);
    if (!id) {
      id = `o${++n}`;
      peers.set(o.id, id);
      targets[id] = { kind: "feature", id: o.id };
      lines.push(`  ${id}{{"${mmText(`${o.kindLabel} ${o.name}`)}"}}:::peer`);
    }
    return id;
  };
  const others = inp.features.filter((x) => x.id !== f.id && x.kind !== "table" && x.kind !== "start");
  // HTTP: この機能のファイルが呼ぶ URL を受けるファイル
  for (const [from, to, sse] of httpLinks(inp.readers)) {
    const a = files.has(from) ? secOf(from) : undefined;
    if (!a) continue;
    const b = files.has(to) ? secOf(to) : undefined;
    if (b && b !== a) E.add(a, b, "thick", httpLabel(sse));
    else if (!b) for (const o of others.filter((x) => x.files.includes(to)).slice(0, 2)) E.add(a, peer(o), "thick", httpLabel(sse));
  }
  // テーブル
  if (f.kind !== "table") {
    const tid = new Map<string, string>();
    for (const { box: a, table, ops } of tableOps(inp.data.tableUses, (file) => (files.has(file) ? secOf(file) : undefined)).values()) {
      let t = tid.get(table);
      if (!t) {
        t = `t${++n}`;
        tid.set(table, t);
        targets[t] = { kind: "feature", id: `table:${table}` };
        lines.push(`  ${t}[("${mmText(table)}")]:::table`);
      }
      E.add(a, t, "solid", tableLabel(ops));
    }
  }
  // データの流れと、相手の機能
  for (const x of inp.signals) {
    const send = sendFiles(x).filter((y) => files.has(y));
    const recv = recvFiles(x).filter((y) => files.has(y));
    if (!send.length && !recv.length) continue;
    const gid = `g${++n}`;
    lines.push(`  ${gid}(["${mmText(x.label)}"]):::flow`);
    const sendCode = codeTag(x.sends[0]?.text ?? "");
    const recvCode = codeTag(x.receives[0]?.text ?? "");
    for (const y of new Set(send.map(secOf).filter(Boolean))) E.add(y!, gid, "dot", `送る${sendCode}`, "#8be9fd");
    for (const y of new Set(recv.map(secOf).filter(Boolean))) E.add(gid, y!, "dot", `受け取る${recvCode}`, "#8be9fd");
    if (send.length) for (const o of others.filter((o) => recvFiles(x).some((y) => !files.has(y) && o.files.includes(y))).slice(0, 3)) E.add(gid, peer(o), "dot", `受け取る${recvCode}`, "#8be9fd");
    if (recv.length) for (const o of others.filter((o) => sendFiles(x).some((y) => !files.has(y) && o.files.includes(y))).slice(0, 3)) E.add(peer(o), gid, "dot", `送る${sendCode}`, "#8be9fd");
  }
  // 組み立て役がつなぐ所
  for (const h of f.handoffs ?? []) {
    const a = secOf(h.from);
    const bs = [...new Set(h.to.map(secOf).filter((x): x is string => !!x))];
    if (!a || !bs.length) continue;
    const id = `v${++n}`;
    targets[id] = { kind: "line", file: h.via, line: h.line };
    lines.push(handoffLines(h, id, a, bs, E));
  }
  const count = E.count;
  lines.push(...E.lines(), ...MAP_CLASSDEFS);
  return { src: lines.join("\n"), targets, boxes: Object.keys(targets).length, edges: count };
}

/** 全部の機能を 1 枚につないだ地図 */
export function joinMapSrc(inp: MapInput, lite = false): MapSrc {
  const lines = ["flowchart LR"];
  const targets: Record<string, MapTarget> = {};
  const E = edgeList();
  let k = 0;
  // 箱を持つ順: ふつうの機能 → 画面 → 起動の入口（テーブルは円柱で描く）
  const rank = (x: FeatureInfo) => (x.kind === "start" ? 2 : x.kind === "screen" ? 1 : 0);
  const feats = inp.features.filter((x) => x.kind !== "table").sort((a, b) => rank(a) - rank(b));
  const owner = new Map<string, FeatureInfo>();
  const boxOf = new Map<string, string>();
  const boxFeat = new Map<string, string>();
  const startBoxes = new Set<string>();
  // 種類ごとの枠 → 機能ごとの枠 → 区切りの箱
  const kinds = [...new Map(feats.map((x) => [x.kind, x.kindLabel])).entries()];
  kinds.forEach(([kind, label], ki) => {
    const body: string[] = [];
    for (const f of feats.filter((x) => x.kind === kind)) {
      const secs = new Map<string, string[]>();
      for (const o of f.order) {
        if (isExample(o.sec) || owner.has(o.path)) continue;
        owner.set(o.path, f);
        (secs.get(o.sec) ?? secs.set(o.sec, []).get(o.sec)!).push(o.path);
      }
      if (!secs.size) continue;
      body.push(`    subgraph F${++k}["${mmText(f.name)}"]`);
      for (const [sec, files] of secs) {
        const id = `n${++k}`;
        targets[id] = { kind: "files", files };
        for (const x of files) boxOf.set(x, id);
        boxFeat.set(id, f.id);
        if (f.kind === "start") startBoxes.add(id);
        body.push(`      ${id}${secBox(sec, files, inp.colorOf(sec, files), inp.changed, 2)}`);
      }
      body.push("    end");
    }
    if (body.length) lines.push(`  subgraph K${ki}["${mmText(label)}"]`, ...body, "  end");
  });
  // import のつながり（同じ機能の中は区切りどうし。機能をまたぐのは値として使うものだけ。lite は起動の入口から出る線を省く）
  const best = new Map<string, LinkKind>();
  for (const [a, b, kind] of inp.data.edges) {
    const x = boxOf.get(a);
    const y = boxOf.get(b);
    if (!x || !y || x === y) continue;
    const cross = boxFeat.get(x) !== boxFeat.get(y);
    if (cross && kind === "type" && !startBoxes.has(x)) continue;
    if (lite && cross && startBoxes.has(x)) continue;
    const key = `${x} ${y}`;
    if (!best.has(key) || RANK[kind] > RANK[best.get(key)!]) best.set(key, kind);
  }
  for (const [key, kind] of best) {
    const [a, b] = key.split(" ");
    E.add(a!, b!, ...linkLine(kind));
  }
  // HTTP
  for (const [from, to, sse] of httpLinks(inp.readers)) {
    const a = boxOf.get(from);
    const b = boxOf.get(to);
    if (a && b && a !== b) E.add(a, b, "thick", httpLabel(sse));
  }
  // テーブル
  const tables = [...new Set(inp.data.tableUses.map(([, t]) => t))].sort();
  if (tables.length) {
    lines.push(`  subgraph Ktable["テーブル"]`);
    const tid = new Map<string, string>();
    for (const t of tables) {
      const id = `n${++k}`;
      tid.set(t, id);
      targets[id] = { kind: "feature", id: `table:${t}` };
      lines.push(`    ${id}[("${mmText(t)}")]:::table`);
    }
    lines.push("  end");
    for (const { box: a, table: t, ops } of tableOps(inp.data.tableUses, (file) => boxOf.get(file)).values()) E.add(a, tid.get(t)!, "solid", tableLabel(ops));
  }
  // データの流れ
  for (const x of inp.signals) {
    const from = [...new Set(sendFiles(x).map((y) => boxOf.get(y)).filter(Boolean))] as string[];
    const to = [...new Set(recvFiles(x).map((y) => boxOf.get(y)).filter(Boolean))] as string[];
    if (!from.length && !to.length) continue;
    const id = `n${++k}`;
    lines.push(`  ${id}(["${mmText(x.label)}"]):::flow`);
    for (const a of from) E.add(a, id, "dot", `送る${codeTag(x.sends[0]?.text ?? "")}`, "#8be9fd");
    for (const b of to) E.add(id, b, "dot", `受け取る${codeTag(x.receives[0]?.text ?? "")}`, "#8be9fd");
  }
  // 組み立て役がつなぐ所
  for (const f of feats) {
    for (const h of f.handoffs ?? []) {
      const a = boxOf.get(h.from);
      const bs = [...new Set(h.to.map((x) => boxOf.get(x)).filter((x): x is string => !!x))];
      if (!a || !bs.length) continue;
      const id = `n${++k}`;
      targets[id] = { kind: "line", file: h.via, line: h.line };
      lines.push(handoffLines(h, id, a, bs, E));
    }
  }
  // 起動の入口のうち、ほかの箱と線でつながらないもの（DB の migrate など）には、動かすコマンドの箱を付ける
  const linked = new Set(E.lines().flatMap((l) => l.match(/\bn\d+\b/g) ?? []));
  for (const st of inp.data.starts) {
    const to = boxOf.get(st.path);
    if (!to || linked.has(to) || !st.hows.length) continue;
    const id = `n${++k}`;
    const hs = st.hows;
    targets[id] = { kind: "line", file: hs[0]!.file, line: hs[0]!.line };
    lines.push(`  ${id}(["${mmText(hs.slice(0, 2).map((h) => h.label).join(" ／ ") + (hs.length > 2 ? ` ほか ${hs.length - 2}` : ""))}"]):::how`);
    E.add(id, to, "solid", "このコマンドで動かす");
  }
  const count = E.count;
  lines.push(...E.lines(), ...MAP_CLASSDEFS);
  return { src: lines.join("\n"), targets, boxes: Object.keys(targets).length, edges: count };
}
