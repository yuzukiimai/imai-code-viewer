// 1 つのプロジェクトの、コードの移動（定義へ移動・実装へ移動・参照・ホバー・名前で探す・呼び出し階層）。
// 拡張子に合う言語サーバーがあれば使い、無ければ文字の検索で代わりに探す（text-nav.ts）。
import { readFileSync, statSync } from "node:fs";
import { basename, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { CallDir, CallNode, CallsResult, HoverResult, NavBy, NavLocation, NavResult, SymbolHit, SymbolResult } from "../../shared/types.ts";
import type { FileSource } from "../files/file-source.ts";
import { isSecretPath } from "../files/secrets.ts";
import { isTestFile } from "../code/code-service.ts";
import { HttpError } from "../http/respond.ts";
import type { Profile } from "../projects/profile.ts";
import { diInfo } from "./di.ts";
import { createLspClient, type LspClient } from "./lsp-client.ts";
import { extOf, serverSpecs, type ServerSpec } from "./servers.ts";
import { textDefinitions, textReferences, textSymbols, wordAt } from "./text-nav.ts";

type Pos = { line: number; character: number };
type Range = { start: Pos; end: Pos };
type LspLocation = { uri: string; range: Range } | { targetUri: string; targetRange: Range; targetSelectionRange?: Range };
type MarkedString = string | { language: string; value: string };
type HoverContents = MarkedString | MarkedString[] | { kind: string; value: string };
type LspCallItem = { name: string; kind: number; detail?: string; uri: string; range: Range; selectionRange: Range };
type LspSymbol = { name: string; kind: number; containerName?: string; location: { uri: string; range?: Range } };

export type NavKind = "definition" | "implementation" | "references";

const MAX_SNIPPET_BYTES = 4 * 1024 * 1024;
const MAX_SYMBOLS = 100;
/** 名前で探す前に開いておくファイルの数の上限（tsconfig ごとに 1 つ） */
const MAX_PRIME = 10;

const SYMBOL_KIND: Record<number, string> = {
  2: "モジュール", 3: "名前空間", 5: "クラス", 6: "メソッド", 7: "プロパティ", 8: "フィールド", 9: "コンストラクタ",
  10: "enum", 11: "interface", 12: "関数", 13: "変数", 14: "定数", 22: "enum の値", 23: "構造体", 26: "型引数",
};

function hoverText(c: HoverContents | undefined): string {
  if (!c) return "";
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.map(hoverText).filter(Boolean).join("\n\n");
  if ("kind" in c) return c.value;
  return `\`\`\`${c.language}\n${c.value}\n\`\`\``;
}

const MAX_CALLS = 200;

const isTest = (p: string) => /(^|\/)(test|tests|__tests__|spec)\/|\.(test|spec)\.[^.]+$/.test(p);

export function createNavService(deps: { root: string; files: FileSource; profile: () => Profile }) {
  const { root, files } = deps;
  const clients = new Map<string, LspClient>();
  let textSymbolCache: SymbolHit[] | null = null;

  const specs = () => serverSpecs(deps.profile());
  const specFor = (path: string): ServerSpec | undefined => specs().find((s) => s.extensions.includes(extOf(path)));
  const clientOf = (spec: ServerSpec): LspClient => {
    const key = `${spec.command} ${spec.args.join(" ")}`;
    let c = clients.get(key);
    if (!c) clients.set(key, (c = createLspClient(spec, root)));
    return c;
  };

  const readText = (path: string): string => {
    const r = files.read(path);
    if ("error" in r) throw new HttpError(r.status, r.error);
    return r.text;
  };

  /** 言語サーバーが返した場所を、画面に出す形にする */
  function toLocation(uri: string, range: Range): NavLocation | null {
    if (!uri.startsWith("file:")) return null;
    const abs = fileURLToPath(uri);
    const rel = relative(root, abs);
    const inside = !!rel && !rel.startsWith("..") && !isAbsolute(rel);
    const relPosix = rel.split(sep).join("/");
    const line = range.start.line + 1;
    const out: NavLocation = {
      path: inside ? relPosix : basename(abs),
      inProject: inside && files.has(relPosix),
      line,
      col: range.start.character + 1,
      endLine: range.end.line + 1,
    };
    if (out.inProject) {
      const r = files.read(relPosix);
      if ("text" in r) out.text = (r.text.split("\n")[line - 1] ?? "").trim().slice(0, 200);
      return out;
    }
    // 開けないファイル（node_modules や TypeScript の lib）は、定義のまわりの数行だけを見せる。
    // 秘匿ファイルと、フォルダの外の .d.ts 以外は読まない
    const readable = inside ? !isSecretPath(relPosix) : abs.endsWith(".d.ts");
    if (readable) {
      try {
        if (statSync(abs).size <= MAX_SNIPPET_BYTES) {
          out.snippet = readFileSync(abs, "utf8").split("\n").slice(line - 1, line + 7).join("\n");
        }
      } catch {
        // 読めなければ場所だけを出す
      }
    }
    return out;
  }

  const toLocations = (res: LspLocation | LspLocation[] | null | undefined): NavLocation[] =>
    (Array.isArray(res) ? res : res ? [res] : [])
      .map((l) => ("targetUri" in l ? toLocation(l.targetUri, l.targetSelectionRange ?? l.targetRange) : toLocation(l.uri, l.range)))
      .filter((l): l is NavLocation => !!l);

  /** ファイルを言語サーバーに送り、位置を LSP の形にする */
  async function prepare(path: string, line: number, col: number) {
    const text = readText(path);
    const word = wordAt(text.split("\n")[line - 1] ?? "", col);
    const spec = specFor(path);
    if (!spec) return { word, client: null, params: null };
    const client = clientOf(spec);
    const abs = join(root, path);
    await client.sync(abs, text);
    const params = { textDocument: { uri: pathToFileURL(abs).href }, position: { line: line - 1, character: col - 1 } };
    return { word, client, params };
  }

  async function locate(kind: NavKind, path: string, line: number, col: number): Promise<NavResult> {
    const { word, client, params } = await prepare(path, line, col);
    const byText = (error?: string): NavResult => {
      if (!word) return { by: "text", word, locations: [], ...(error ? { error } : {}) };
      const locations = kind === "references" ? textReferences(files, word) : textDefinitions(files, word);
      return { by: "text", word, locations, ...(error ? { error } : {}) };
    };
    if (!client || !params) return byText();
    try {
      const method = `textDocument/${kind}`;
      const res = await client.request<LspLocation[] | LspLocation | null>(
        method,
        kind === "references" ? { ...params, context: { includeDeclaration: true } } : params,
      );
      return { by: "lsp", word, locations: toLocations(res) };
    } catch (e) {
      return byText(`言語サーバーで調べられなかったため、文字の検索で探しました: ${(e as Error).message}`);
    }
  }

  async function hover(path: string, line: number, col: number): Promise<HoverResult> {
    const { client, params } = await prepare(path, line, col);
    if (!client || !params) return { by: "text", text: "" };
    const [res, di] = await Promise.all([
      client.request<{ contents?: HoverContents } | null>("textDocument/hover", params).catch(() => null),
      diInfo({ locate, read: (p) => { const r = files.read(p); return "text" in r ? r.text : null; }, isTest: isTestFile }, path, line, col).catch(() => null),
    ]);
    return { by: "lsp", text: hoverText(res?.contents), ...(di ? { di } : {}) };
  }

  /** 呼び出し階層。言語サーバーが無い言語では出せない（文字の検索では、どの関数の中かが分からないため） */
  async function calls(path: string, line: number, col: number, dir: CallDir): Promise<CallsResult> {
    const { client, params } = await prepare(path, line, col);
    if (!client || !params) return { root: null, items: [], error: "このファイルの言語サーバーが無いため、呼び出し階層は出せません" };
    const node = (it: LspCallItem): CallNode | null => {
      const loc = toLocation(it.uri, it.selectionRange);
      if (!loc) return null;
      // ファイルの直下（関数の外）から呼んでいるときは、名前がファイルのパスになることがある
      const isFile = it.kind === 1 || it.kind === 2 || it.name.includes("/") || it.name.includes(sep);
      return {
        name: isFile ? `${loc.path.split("/").at(-1)}（ファイルの直下）` : it.name,
        kind: isFile ? "ファイル" : (SYMBOL_KIND[it.kind] ?? ""),
        detail: it.detail ?? "",
        path: loc.path,
        inProject: loc.inProject,
        line: loc.line,
        col: loc.col,
      };
    };
    try {
      const prepared = await client.request<LspCallItem[] | null>("textDocument/prepareCallHierarchy", params);
      const item = prepared?.[0];
      const root = item ? node(item) : null;
      if (!item || !root) return { root: null, items: [], error: "ここには呼び出し階層がありません（関数・メソッドの名前の上で使ってください）" };
      const sitesOf = (uri: string, ranges: Range[]) => {
        const seen = new Set<number>();
        return ranges
          .map((r) => toLocation(uri, r))
          .filter((l): l is NavLocation => !!l && !seen.has(l.line) && !!seen.add(l.line))
          .map((l) => ({ path: l.path, line: l.line }));
      };
      const items: CallsResult["items"] = [];
      if (dir === "in") {
        const res = await client.request<{ from: LspCallItem; fromRanges: Range[] }[] | null>("callHierarchy/incomingCalls", { item });
        for (const c of res ?? []) {
          const n = node(c.from);
          if (n) items.push({ ...n, sites: sitesOf(c.from.uri, c.fromRanges) });
        }
      } else {
        const res = await client.request<{ to: LspCallItem; fromRanges: Range[] }[] | null>("callHierarchy/outgoingCalls", { item });
        for (const c of res ?? []) {
          const n = node(c.to);
          if (n) items.push({ ...n, sites: sitesOf(item.uri, c.fromRanges) });
        }
      }
      // フォルダの中のものを先に、テストは後ろに
      items.sort((a, b) => Number(b.inProject) - Number(a.inProject) || Number(isTest(a.path)) - Number(isTest(b.path)) || a.path.localeCompare(b.path) || a.line - b.line);
      return { root, items: items.slice(0, MAX_CALLS) };
    } catch (e) {
      return { root: null, items: [], error: `言語サーバーで調べられませんでした: ${(e as Error).message}` };
    }
  }

  /** 名前で探す前に、tsconfig ごとに 1 つのファイルを開いて、言語サーバーにプロジェクトを読ませる */
  async function prime(spec: ServerSpec, client: LspClient) {
    if (client.openCount() > 0) return;
    const list = files.list().filter((p) => spec.extensions.includes(extOf(p)) && !p.includes("node_modules/"));
    const dirs = files
      .list()
      .filter((p) => /(^|\/)(tsconfig|jsconfig)\.json$/.test(p) && !p.includes("node_modules/"))
      .map((p) => p.replace(/[^/]*$/, ""));
    const picks = new Set<string>();
    for (const d of dirs.length ? dirs : [""]) {
      const f = list.find((p) => p.startsWith(d) && !isTest(p));
      if (f) picks.add(f);
      if (picks.size >= MAX_PRIME) break;
    }
    for (const p of picks) {
      const r = files.read(p);
      if ("text" in r) await client.sync(join(root, p), r.text);
    }
  }

  async function symbols(q: string): Promise<SymbolResult> {
    const query = q.trim();
    if (!query) return { by: [], symbols: [] };
    const all = specs();
    const used = new Map<string, ServerSpec>();
    for (const p of files.list()) {
      const s = all.find((x) => x.extensions.includes(extOf(p)));
      if (s) used.set(s.name, s);
    }
    const hits: SymbolHit[] = [];
    const by = new Set<NavBy>();
    await Promise.all(
      [...used.values()].map(async (spec) => {
        const client = clientOf(spec);
        try {
          await prime(spec, client);
          const res = await client.request<LspSymbol[] | null>("workspace/symbol", { query });
          by.add("lsp");
          for (const s of res ?? []) {
            const l = toLocation(s.location.uri, s.location.range ?? { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } });
            if (!l?.inProject) continue;
            hits.push({ name: s.name, kind: SYMBOL_KIND[s.kind] ?? "名前", container: s.containerName || undefined, path: l.path, line: l.line, col: l.col });
          }
        } catch {
          // 言語サーバーが使えなければ、その言語は文字の検索に任せる
          used.delete(spec.name);
        }
      }),
    );
    // 言語サーバーで調べていないファイルは、文字の検索で拾う
    const covered = new Set([...used.values()].flatMap((s) => s.extensions));
    textSymbolCache ??= textSymbols(files, files.list());
    const lower = query.toLowerCase();
    const fromText = textSymbolCache.filter((s) => !covered.has(extOf(s.path)) && s.name.toLowerCase().includes(lower));
    if (fromText.length) by.add("text");
    hits.push(...fromText);

    const rank = (s: SymbolHit) => {
      const n = s.name.toLowerCase();
      // テストのファイルは、すべて後ろに回す
      return (n === lower ? 0 : n.startsWith(lower) ? 1 : n.includes(lower) ? 2 : 3) + (isTest(s.path) ? 10 : 0);
    };
    const seen = new Set<string>();
    return {
      by: [...by],
      symbols: hits
        .filter((s) => {
          const k = `${s.path}:${s.line}:${s.name}`;
          return seen.has(k) ? false : (seen.add(k), true);
        })
        .sort((a, b) => rank(a) - rank(b) || a.name.length - b.name.length || a.path.localeCompare(b.path))
        .slice(0, MAX_SYMBOLS),
    };
  }

  /** 処理の流れ（flow.ts）のための、言語サーバーそのもの。そのファイルを送ってから返す。言語サーバーが無ければ null */
  async function lspFor(path: string): Promise<LspClient | null> {
    const spec = specFor(path);
    if (!spec) return null;
    const client = clientOf(spec);
    await client.sync(join(root, path), readText(path));
    return client;
  }

  return {
    locate,
    hover,
    calls,
    symbols,
    lspFor,
    toLocation,
    /** このファイルを言語サーバーで調べられるか（言語サーバーの名前） */
    serverName: (path: string) => specFor(path)?.name ?? null,
    /** フォルダの中のファイルが変わった */
    filesChanged(rels: string[]) {
      textSymbolCache = null;
      const changes = rels.map((r) => {
        const abs = join(root, r);
        let exists = true;
        try {
          statSync(abs);
        } catch {
          exists = false;
        }
        return { abs, exists };
      });
      for (const c of clients.values()) c.changed(changes);
    },
    close() {
      for (const c of clients.values()) c.stop();
      clients.clear();
    },
  };
}

export type NavService = ReturnType<typeof createNavService>;
