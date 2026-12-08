// 処理の流れ。「この URL を叩くと何が動くか」「この画面は何を置いて、何を呼ぶか」を、コードからたどる。
// - TypeScript の API でなく、言語サーバー（呼び出し階層・定義・実装）を使う。だから TS 以外でも、
//   呼び出し階層の使える言語サーバーがあればたどれる
// - 入口: URL はルートの処理（.post(…) の中）、画面は createFileRoute({ loader, component, … }) のそれぞれ（無ければ export default）。
//   名前の無い関数（(c) => …）は呼び出し階層が使えないので、中の呼び出し・置いている部品・渡している関数を文字で探し、定義へ進む
// - interface のメソッドを呼んでいるときは、それを実装したもの（クラスのメソッド）へ進む。何通りもあれば全部（choice）
// - フォルダの外（ライブラリ）とテストは、たどらない
// - 1 つの関数の中の、テーブルの読み書き（Drizzle の書き方）・サーバーを呼ぶ所・データの流れ（送る・受け取る）を拾う
// AI は使わない。実行もしないので、if の分かれ道のどちらも出る
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { FlowResult, FlowStep, NavLocation, ReadersResult, RouteInfo, SignalInfo } from "../../shared/types.ts";
import { callsInText, closeOf, commentAbove, routeOfCall } from "../code/readers.ts";
import type { LspClient } from "./lsp-client.ts";

type Pos = { line: number; character: number };
type Range = { start: Pos; end: Pos };
type Item = { name: string; kind: number; detail?: string; uri: string; range: Range; selectionRange: Range };
type LspLocation = { uri: string; range: Range } | { targetUri: string; targetRange: Range; targetSelectionRange?: Range };

export type FlowDeps = {
  root: string;
  lspFor: (path: string) => Promise<LspClient | null>;
  toLocation: (uri: string, range: Range) => NavLocation | null;
  read: (path: string) => string | null;
  readers: () => ReadersResult;
  signals: () => SignalInfo[];
  /** Hono の RPC のクライアントの変数名（正規表現。profile の readers.client） */
  client: () => string | undefined;
};

const MAX_DEPTH = 7;
const MAX_NODES = 150;
const MAX_KIDS = 25;
/** 呼び出し階層に出ないメソッドの呼び出しを、定義へで補うときの、1 つの関数で聞く数の上限 */
const MAX_EXTRA_DEFS = 40;
const isTest = (p: string) => /(^|\/)(test|tests|__tests__|spec)\/|\.(test|spec)\.[^.]+$/.test(p);
/** 呼び出しに見えるが、たどらない語 */
const NOT_CALL = new Set(["if", "for", "while", "switch", "return", "function", "catch", "typeof", "await", "new", "super", "import", "require", "async", "void", "delete", "in", "of", "instanceof", "yield", "throw", "case"]);
/** メソッド・プロパティ・コンストラクタ（interface を通して呼ぶかもしれないもの） */
const METHOD_KINDS = new Set([6, 7, 9]);
const DB_OP: Record<string, string> = {
  select: "SELECT（読む）",
  from: "SELECT（読む）",
  insert: "INSERT（足す）",
  update: "UPDATE（書き換える）",
  delete: "DELETE（消す）",
  innerJoin: "JOIN（つなげて読む）",
  leftJoin: "JOIN（つなげて読む）",
};
/** 画面の入口の役（TanStack Router の createFileRoute の中） */
const ROLE: Record<string, string> = {
  beforeLoad: "beforeLoad（読む前の確かめ）",
  loader: "loader（画面を出す前に読むデータ）",
  component: "component（画面の本体）",
  pendingComponent: "pendingComponent（読み込み中の画面）",
  errorComponent: "errorComponent（読み込みに失敗したときの画面）",
  notFoundComponent: "notFoundComponent（見つからないときの画面）",
};

const lineAt = (t: string, i: number) => t.slice(0, i).split("\n").length;
/** その行（1 から）の頭の文字の位置。行が無ければ文の終わり */
const offsetOfLine = (t: string, line: number) => {
  let off = 0;
  for (let l = 1; l < line; l++) {
    const n = t.indexOf("\n", off);
    if (n < 0) return t.length;
    off = n + 1;
  }
  return off;
};
const colAt = (t: string, i: number) => i - t.lastIndexOf("\n", i - 1);

export function createFlowTracer(d: FlowDeps) {
  const posParams = (path: string, line: number, col: number) => ({
    textDocument: { uri: pathToFileURL(join(d.root, path)).href },
    position: { line: line - 1, character: col - 1 },
  });
  const inside = (l: NavLocation | null): l is NavLocation => !!l && l.inProject && !isTest(l.path);
  const locsOf = (res: LspLocation | LspLocation[] | null | undefined) =>
    (Array.isArray(res) ? res : res ? [res] : []).map((l) => ("targetUri" in l ? d.toLocation(l.targetUri, l.targetSelectionRange ?? l.targetRange) : d.toLocation(l.uri, l.range))).filter(inside);

  async function request<T>(path: string, method: string, params: unknown): Promise<T | null> {
    const c = await d.lspFor(path).catch(() => null);
    if (!c) return null;
    return c.request<T>(method, params).catch(() => null);
  }
  async function itemAt(path: string, line: number, col: number): Promise<Item | null> {
    return (await request<Item[]>(path, "textDocument/prepareCallHierarchy", posParams(path, line, col)))?.[0] ?? null;
  }
  const locOfItem = (it: Item) => d.toLocation(it.uri, it.selectionRange);

  /** 呼んだ先。interface のメソッドなら、実装へ（何通りもあれば全部） */
  async function expand(it: Item): Promise<{ item: Item; via?: string; choice?: number }[]> {
    if (!METHOD_KINDS.has(it.kind)) return [{ item: it }];
    const l = locOfItem(it);
    if (!l) return [{ item: it }];
    const impls = locsOf(await request<LspLocation[]>(l.path, "textDocument/implementation", posParams(l.path, l.line, l.col))).filter(
      (x) => !(x.path === l.path && x.line === l.line),
    );
    if (!impls.length) return [{ item: it }];
    const items = (await Promise.all(impls.slice(0, MAX_KIDS).map((x) => itemAt(x.path, x.line, x.col)))).filter((x): x is Item => !!x);
    if (!items.length) return [{ item: it }];
    const via = it.detail || (d.read(l.path)?.split("\n").slice(0, l.line).reverse().find((x) => /\b(interface|abstract class|type)\s+\w+/.test(x))?.match(/\b(?:interface|class|type)\s+(\w+)/)?.[1] ?? "");
    return items.map((item) => ({ item, via, ...(items.length > 1 ? { choice: items.length } : {}) }));
  }

  /** 1 つの関数を、木の 1 つの節にする（中はまだ） */
  function stepOf(it: Item): FlowStep | null {
    const l = locOfItem(it);
    if (!l) return null;
    const text = d.read(l.path) ?? "";
    // 行は名前の行（range の頭は、上のコメントを含むことがある）
    const start = l.line;
    const end = Math.max(start, it.range.end.line + 1);
    const cls = it.detail && METHOD_KINDS.has(it.kind) && /^[A-Za-z_$][\w$]*$/.test(it.detail) ? `${it.detail}.` : "";
    const step: FlowStep = { name: `${cls}${it.name}`, path: l.path, line: start, endLine: end, comment: commentAbove(text, start), db: [], apis: [], signals: [], children: [] };
    const lines = text.split("\n");
    if (/\basync\b/.test(lines[start - 1] ?? "")) step.async = true;
    fillUses(step, lines);
    return step;
  }

  /** 関数の中の、テーブルの読み書き・サーバーを呼ぶ所・データの流れ */
  function fillUses(step: FlowStep, lines: string[]) {
    const rd = d.readers();
    const tables = new Map(rd.tables.map((t) => [t.var, t.name]));
    const body = lines.slice(step.line - 1, step.endLine).join("\n");
    const seen = new Set<string>();
    for (const m of body.matchAll(/\.\s*(select|from|insert|update|delete|innerJoin|leftJoin)\(\s*([A-Za-z_$][\w$]*)/g)) {
      const table = tables.get(m[2]!);
      const op = DB_OP[m[1]!]!;
      if (!table || seen.has(`${op}|${table}`)) continue;
      seen.add(`${op}|${table}`);
      step.db.push({ op, table, line: step.line + lineAt(body, m.index!) - 1 });
    }
    for (const m of body.matchAll(/\.\s*(query|execute)\(\s*[`"']\s*(LISTEN|NOTIFY|UNLISTEN|SELECT|INSERT|UPDATE|DELETE)\b/gi)) {
      const op = `SQL を直接流す（${m[2]!.toUpperCase()}）`;
      if (seen.has(op)) continue;
      seen.add(op);
      step.db.push({ op, table: "", line: step.line + lineAt(body, m.index!) - 1 });
    }
    const routeLines = new Set(rd.routes.filter((r) => r.file === step.path).map((r) => r.line));
    for (const c of callsInText(body, d.client())) {
      const line = step.line + lineAt(body, c.index) - 1;
      // createFileRoute("/users") の文字は、画面の URL（サーバーを呼んではいない）
      if (/Route\s*\(\s*$/.test(body.slice(Math.max(0, c.index - 30), c.index))) continue;
      const r = routeOfCall(c, rd.routes);
      if (!r || routeLines.has(line) || step.apis.some((x) => x.method === r.method && x.url === r.url)) continue;
      step.apis.push({ method: r.method, url: r.url, line, route: `${r.method} ${r.url}` });
    }
    for (const s of d.signals())
      for (const [side, sites] of [["send", s.sends], ["receive", s.receives]] as const)
        for (const x of sites) if (x.file === step.path && x.line >= step.line && x.line <= step.endLine) step.signals.push({ id: s.id, label: s.label, side, line: x.line });
  }

  type Ctx = { seen: Set<string>; budget: { n: number } };

  /** 関数をたどって、中で呼んでいるものを子にする */
  async function grow(step: FlowStep, it: Item, depth: number, ctx: Ctx) {
    const key = `${step.path}:${step.line}`;
    if (ctx.seen.has(key)) return void (step.again = true);
    ctx.seen.add(key);
    ctx.budget.n++;
    if (depth >= MAX_DEPTH) return void (step.cut = true);
    const out = (await request<{ to: Item; fromRanges: Range[] }[]>(step.path, "callHierarchy/outgoingCalls", { item: it })) ?? [];
    const calls = out
      .filter((c) => inside(locOfItem(c.to)))
      .map((c) => ({ to: c.to, at: c.fromRanges.map((r) => r.start).sort((a, b) => a.line - b.line || a.character - b.character)[0] ?? { line: 0, character: 0 } }))
      .sort((a, b) => a.at.line - b.at.line || a.at.character - b.at.character);
    const found = calls.map((c) => ({ item: c.to, callLine: c.at.line + 1 }));
    // 呼び出し階層に出ないメソッドの呼び出し（TypeScript 7 では、Pick<I, "m"> の型の値の .m( が出ない）を、定義へ（言語サーバー）で補う
    const text = d.read(step.path) ?? "";
    const from = offsetOfLine(text, step.line);
    const to = offsetOfLine(text, step.endLine + 1);
    const known = new Set(found.map((c) => { const l = locOfItem(c.item); return l ? `${l.path}:${l.line}` : ""; }));
    const covered = new Set(out.flatMap((c) => c.fromRanges.map((r) => `${r.start.line + 1}:${r.start.character + 1}`)));
    let asked = 0;
    for (const m of text.slice(from, to).matchAll(/\.\s*([A-Za-z_$][\w$]*)\s*(?:<[^()]*>)?\s*\(/g)) {
      if (NOT_CALL.has(m[1]!) || asked >= MAX_EXTRA_DEFS) continue;
      const index = from + m.index! + m[0].indexOf(m[1]!);
      if (covered.has(`${lineAt(text, index)}:${colAt(text, index)}`)) continue;
      asked++;
      for (const x of await defsAt(step.path, text, index)) if (!known.has(x.key) && known.add(x.key)) found.push(x);
    }
    found.sort((a, b) => a.callLine - b.callLine);
    await addChildren(step, found, depth, ctx);
  }

  async function addChildren(step: FlowStep, calls: { item: Item; callLine: number; role?: string }[], depth: number, ctx: Ctx) {
    const done = new Set<string>();
    for (const c of calls) {
      const targets = await expand(c.item);
      for (const t of targets) {
        const child = stepOf(t.item);
        if (!child) continue;
        const k = `${child.path}:${child.line}`;
        if (done.has(k)) continue;
        done.add(k);
        if (ctx.budget.n >= MAX_NODES || step.children.length >= MAX_KIDS) {
          step.cut = true;
          return;
        }
        child.callLine = c.callLine;
        if (c.role) child.role = c.role;
        if (t.via) child.via = t.via;
        if (t.choice) child.choice = t.choice;
        step.children.push(child);
        await grow(child, t.item, depth + 1, ctx);
      }
    }
  }

  /** 名前の無い関数などの中の、呼び出し（name(・.name(）・置いている部品（<Name）・渡している関数（(name)・, name)）の定義 */
  async function sitesIn(path: string, text: string, from: number, to: number): Promise<{ item: Item; callLine: number }[]> {
    const body = text.slice(from, to);
    const sites: { name: string; index: number }[] = [];
    for (const m of body.matchAll(/(?<![\w$])([A-Za-z_$][\w$]*)\s*(?:<[^()]*>)?\s*\(|<([A-Z][\w$]*)[\s/>]|[(,]\s*([A-Za-z_$][\w$]*)\s*(?=[,)])/g)) {
      const name = m[1] ?? m[2] ?? m[3]!;
      if (NOT_CALL.has(name)) continue;
      sites.push({ name, index: from + m.index! + m[0].indexOf(name) });
    }
    const out: { item: Item; callLine: number }[] = [];
    const seen = new Set<string>();
    for (const s of sites.slice(0, 200)) for (const x of await defsAt(path, text, s.index)) if (!seen.has(x.key) && seen.add(x.key)) out.push(x);
    return out;
  }

  /** 文の中の index の位置の名前の、定義（関数なら呼び出し階層の形で） */
  async function defsAt(path: string, text: string, index: number): Promise<{ item: Item; callLine: number; key: string }[]> {
    const line = lineAt(text, index);
    const defs = locsOf(await request<LspLocation[]>(path, "textDocument/definition", posParams(path, line, colAt(text, index))));
    const out: { item: Item; callLine: number; key: string }[] = [];
    for (const l of defs) {
      const it = await itemAt(l.path, l.line, l.col);
      if (it) out.push({ item: it, callLine: line, key: `${l.path}:${l.line}` });
    }
    return out;
  }

  async function traceRoute(r: RouteInfo): Promise<FlowStep | null> {
    const text = d.read(r.file);
    if (text == null) return null;
    const lines = text.split("\n");
    // ルートの行の、メソッドの名前（.post）の後ろのカッコ
    const lineStart = lines.slice(0, r.line - 1).join("\n").length + (r.line > 1 ? 1 : 0);
    const m = new RegExp(`\\b${r.method.toLowerCase()}\\s*\\(|\\b(?:on|all|use)\\s*\\(`, "i").exec(text.slice(lineStart));
    if (!m) return null;
    const open = lineStart + m.index + m[0].length - 1;
    const close = closeOf(text, open);
    const root: FlowStep = { name: "ルートの処理", path: r.file, line: r.line, endLine: lineAt(text, close), comment: commentAbove(text, r.line), db: [], apis: [], signals: [], children: [] };
    fillUses(root, lines);
    const ctx: Ctx = { seen: new Set([`${r.file}:${r.line}`]), budget: { n: 1 } };
    await addChildren(root, await sitesIn(r.file, text, open + 1, close), 0, ctx);
    return root;
  }

  async function traceScreen(file: string): Promise<FlowStep | null> {
    const text = d.read(file);
    if (text == null) return null;
    const root: FlowStep = { name: "画面の入口", path: file, line: 1, endLine: text.split("\n").length, comment: "", db: [], apis: [], signals: [], children: [] };
    const ctx: Ctx = { seen: new Set([`${file}:1`]), budget: { n: 1 } };
    const calls: { item: Item; callLine: number; role?: string }[] = [];
    // TanStack Router: createFileRoute(…)({ loader, component, … })
    const cr = /\bcreate\w*Route\b(?:\s*<[^>]*>)?\s*(?:\([^()]*\)\s*)*\(\s*\{/.exec(text);
    if (cr) {
      const open = cr.index + cr[0].length - 1;
      const close = closeOf(text, open);
      root.line = lineAt(text, cr.index);
      root.endLine = lineAt(text, close);
      root.comment = commentAbove(text, root.line);
      const obj = text.slice(open + 1, close);
      for (const p of obj.matchAll(/(?:^|[,{\s])(beforeLoad|loader|component|pendingComponent|errorComponent|notFoundComponent)\s*(:|\()/g)) {
        const role = ROLE[p[1]!]!;
        const at = open + 1 + p.index! + p[0].indexOf(p[1]!);
        // component: UsersPage（名前）なら定義へ、(…) => … や loader() { … } なら中を探す
        const rest = text.slice(at + p[1]!.length);
        const name = p[2] === ":" ? rest.match(/^\s*:\s*([A-Za-z_$][\w$]*)\s*[,}\n]/)?.[1] : undefined;
        if (name) {
          for (const s of await defsAt(file, text, at + p[1]!.length + rest.indexOf(name))) calls.push({ ...s, role });
          continue;
        }
        const bodyOpen = text.slice(at).search(/[({]/) + at;
        const f = text.slice(bodyOpen);
        const arrow = /^\([^)]*\)\s*(?::[^=]*)?=>\s*/.exec(f);
        const s0 = arrow ? bodyOpen + arrow[0].length : bodyOpen;
        const e0 = /[({[]/.test(text[s0] ?? "") ? closeOf(text, s0) : text.indexOf("\n", s0);
        for (const s of await sitesIn(file, text, s0, e0)) calls.push({ ...s, role });
      }
    } else {
      // Next.js など: export default の関数
      const m = /export\s+default\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|export\s+default\s+([A-Za-z_$][\w$]*)\s*;?\s*$/m.exec(text);
      const name = m?.[1] ?? m?.[2];
      if (name) {
        const i = m!.index + m![0].lastIndexOf(name);
        const it = await itemAt(file, lineAt(text, i), colAt(text, i));
        if (it) calls.push({ item: it, callLine: lineAt(text, i), role: "画面の本体" });
        else for (const s of await defsAt(file, text, i)) calls.push({ ...s, role: "画面の本体" });
      }
    }
    fillUses(root, text.split("\n"));
    await addChildren(root, calls, 0, ctx);
    return root;
  }

  /** start: "GET /users" か "SCREEN /users" */
  async function trace(start: string): Promise<FlowResult> {
    const rd = d.readers();
    const [head, ...rest] = start.trim().split(/\s+/);
    const url = rest.join(" ");
    if (head === "SCREEN") {
      const screen = rd.screens.find((s) => s.url === url);
      if (!screen) return { start, root: null, error: `画面 ${url} が見つかりません` };
      if (!(await d.lspFor(screen.file).catch(() => null))) return { start, screen, root: null, error: "このファイルの言語サーバーが無いため、たどれません" };
      return { start, screen, root: await traceScreen(screen.file) };
    }
    const route = rd.routes.find((r) => r.method === head && r.url === url);
    if (!route) return { start, root: null, error: `URL ${start} が見つかりません` };
    if (!(await d.lspFor(route.file).catch(() => null))) return { start, route, root: null, error: "このファイルの言語サーバーが無いため、たどれません" };
    const root = await traceRoute(route);
    return root ? { start, route, root } : { start, route, root: null, error: "ルートの処理が見つかりませんでした" };
  }

  // 同じ入口は、ファイルが変わるまで覚えておく（たどるのに数秒かかることがある）
  const cache = new Map<string, Promise<FlowResult>>();
  return {
    trace(start: string): Promise<FlowResult> {
      let p = cache.get(start);
      if (!p) {
        p = trace(start).catch((e: Error) => ({ start, root: null, error: e.message }));
        cache.set(start, p);
      }
      return p;
    },
    invalidate: () => cache.clear(),
  };
}

export type FlowTracer = ReturnType<typeof createFlowTracer>;
