// リポジトリの中での「使われ方」を集める。AI は使わない。
// - 書き方（早見表の項目）が、どのファイルのどの行で使われているか（shared/syntax/code-syntax.ts の syntaxKeys）
// - 組み込みオブジェクト（Array・Promise など）とライブラリの関数を、どこでいくつ使っているか
// TypeScript の型は使わず、「どこから来た名前か」を文字で見分ける:
// - ライブラリ: import した名前の使い方（z.object(・useState(・new Hono(・<Link）。名前空間なら「ライブラリ:メンバー」
// - ライブラリのオブジェクトのメソッド（c.json(・.where( など）: 辞書（shared/api-ja.ts）の持ち主ごとの名前を、そのライブラリを import しているファイルでだけ数える
// - 組み込み: 持ち主を書く形（JSON.parse(・Promise.all(・Math.max(）、関数（setTimeout(・fetch(）、new Map( など。
//   持ち主を書かないメソッド（.map(・.startsWith( など）は、名前で持ち主が 1 つに決まるものだけ（.get( などは数えない）。guess を付ける
import { API_JA } from "../../shared/api-ja.ts";
import { syntaxKeys } from "../../shared/syntax/code-syntax.ts";
import type { ApiUse, UsageExample, UsageResult } from "../../shared/types.ts";
import { libDesc } from "./libs.ts";
import { libName } from "./resolve.ts";

const MAX_OCC = 60;
const MAX_SIZE = 512 * 1024;
const CODE = /\.(?:[cm]?[jt]sx?)$/i;

/** 辞書の持ち主 → ライブラリ（ライブラリのオブジェクトのメソッドを、そのライブラリを import しているファイルでだけ数える） */
const OWNER_LIB: Record<string, string> = {
  ColumnBuilder: "drizzle-orm",
  PgColumnBuilder: "drizzle-orm",
  PgDateColumnBaseBuilder: "drizzle-orm",
  PgIntColumnBaseBuilder: "drizzle-orm",
  PgUUIDBuilder: "drizzle-orm",
  PgDatabase: "drizzle-orm",
  PgSelectBuilder: "drizzle-orm",
  PgSelectQueryBuilderBase: "drizzle-orm",
  PgInsertBuilder: "drizzle-orm",
  PgInsertBase: "drizzle-orm",
  PgUpdateBuilder: "drizzle-orm",
  PgUpdateBase: "drizzle-orm",
  PgDeleteBase: "drizzle-orm",
  UniqueOnConstraintBuilder: "drizzle-orm",
  UniqueConstraintBuilder: "drizzle-orm",
  ForeignKeyBuilder: "drizzle-orm",
  ZodType: "zod",
  ZodObject: "zod",
  ZodArray: "zod",
  Hono: "hono",
  Context: "hono",
  HonoRequest: "hono",
  HTTPException: "hono",
  StreamingApi: "hono",
  SSEStreamingApi: "hono",
  WSContext: "hono",
  JestAssertion: "vitest",
  Assertion: "vitest",
  AsymmetricMatchersContaining: "vitest",
  ExpectStatic: "vitest",
  VitestUtils: "vitest",
  MockInstance: "vitest",
  ExtendedAPI: "vitest",
  RouteExtensions: "@tanstack/react-router",
  RouterCore: "@tanstack/react-router",
  BaseLogger: "pino",
  LoggerExtras: "pino",
};
/** 持ち主を書かない組み込みのメソッドで、数えてよい持ち主（先のものほど優先） */
const BUILTIN_OWNERS = ["Array", "String", "Promise", "Date", "Number", "RegExp", "Element", "EventTarget", "TextDecoder", "TextEncoder", "ReadableStream"];
/** 名前だけでは持ち主が分からないもの（ライブラリにも同じ名前が多い）。数えない */
const AMBIGUOUS = new Set(["get", "set", "has", "delete", "keys", "values", "entries", "size", "length", "from", "on", "send", "close", "json", "text", "body", "status", "ok", "headers", "data", "value", "open", "write", "read", "error", "message", "name", "cause", "url", "env", "emit", "exit", "now", "parse", "add", "append", "match", "catch", "finally", "cancel", "find"]);
/** 持ち主を書く組み込み（Owner.name( の形） */
const STATIC_OWNERS = new Set(["Array", "Object", "JSON", "Math", "Number", "String", "Promise", "Date", "Reflect", "Symbol", "Buffer", "URL", "Intl", "console", "process", "AbortSignal", "Response", "Error", "Performance", "performance"]);
const NODE_OWNERS = new Set(["Buffer", "process"]);
/** 組み込みの関数・new するもの（辞書に名前だけで書いてあるもの） */
const GLOBAL_FNS = ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "setImmediate", "fetch", "encodeURIComponent", "decodeURIComponent", "structuredClone", "queueMicrotask", "parseInt", "parseFloat", "String", "Number", "Boolean"];
const NEW_GLOBALS = ["Map", "Set", "WeakMap", "Date", "Error", "TypeError", "URL", "URLSearchParams", "Promise", "AbortController", "TextEncoder", "TextDecoder", "RegExp", "EventSource", "WebSocket", "Headers", "Response", "Request", "FormData", "Blob", "Uint8Array", "ArrayBuffer", "DataView", "ReadableStream", "Worker", "Event", "MessageEvent"];

type Hit = { origin: string; owner: string; name: string; display: string; guess?: boolean };

/** 辞書の、持ち主を書かないメソッドの名前 → 持ち主（組み込みなら BUILTIN_OWNERS の順、ライブラリなら OWNER_LIB の順） */
function memberTables() {
  const builtin = new Map<string, string>();
  const lib = new Map<string, Map<string, string>>();
  const keys = Object.keys(API_JA).filter((k) => !k.includes(":") && k.includes("."));
  for (const owner of BUILTIN_OWNERS)
    for (const k of keys) {
      const [o, n] = k.split(".") as [string, string];
      if (o === owner && !AMBIGUOUS.has(n) && !builtin.has(n)) builtin.set(n, o);
    }
  for (const k of keys) {
    const [o, n] = k.split(".") as [string, string];
    const l = OWNER_LIB[o];
    if (!l) continue;
    const m = lib.get(l) ?? lib.set(l, new Map()).get(l)!;
    if (!m.has(n)) m.set(n, o);
  }
  // ライブラリにもある名前は、組み込みとしては数えない（.where( は Drizzle、.parse( は Zod など）
  for (const m of lib.values()) for (const n of m.keys()) builtin.delete(n);
  return { builtin, lib };
}

const NODE_BUILTIN = new Set(["fs", "path", "os", "crypto", "child_process", "http", "https", "url", "util", "events", "stream", "net", "zlib", "assert", "worker_threads", "readline", "buffer", "process", "timers", "fs/promises", "stream/promises", "timers/promises", "test"]);
const originOfSpec = (spec: string): string | null => {
  if (spec.startsWith(".") || spec.startsWith("/") || spec.startsWith("~") || spec.startsWith("#")) return null;
  if (spec.startsWith("node:") || NODE_BUILTIN.has(spec)) return "node";
  if (/^@\//.test(spec)) return null; // よくある、フォルダの中を指す別名
  const n = libName(spec);
  return n.startsWith("@types/") ? n.slice(7) : n;
};

/** import の一覧（このファイルで、名前 → どのライブラリの何か） */
function importsOf(t: string): { locals: Map<string, { origin: string; imported: string; ns: boolean }>; libs: Set<string> } {
  const locals = new Map<string, { origin: string; imported: string; ns: boolean }>();
  const libs = new Set<string>();
  for (const m of t.matchAll(/^\s*import\s+(?!type\b)([\s\S]*?)\s+from\s+["']([^"']+)["']/gm)) {
    const origin = originOfSpec(m[2]!);
    if (!origin) continue;
    libs.add(origin);
    const clause = m[1]!.trim();
    const ns = clause.match(/\*\s+as\s+([\w$]+)/);
    if (ns) locals.set(ns[1]!, { origin, imported: ns[1]!, ns: true });
    const def = clause.match(/^([\w$]+)\s*(?:,|$)/);
    if (def) locals.set(def[1]!, { origin, imported: def[1]!, ns: false });
    const named = clause.match(/\{([^}]*)\}/);
    for (const part of named?.[1]!.split(",") ?? []) {
      const p = part.trim().replace(/^type\s+/, "");
      if (!p || part.trim().startsWith("type ")) continue;
      const [imported, local] = p.split(/\s+as\s+/).map((x) => x.trim()) as [string, string | undefined];
      locals.set(local ?? imported, { origin, imported, ns: false });
    }
  }
  for (const m of t.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) {
    const o = originOfSpec(m[1]!);
    if (o) libs.add(o);
  }
  return { locals, libs };
}

/** 同じ使い方の別のライブラリ（説明はこちらの名前で引く） */
const SAME_API: Record<string, string> = { preact: "react", "preact/compat": "react", "@vitest/expect": "vitest" };
export function apiJa(e: { owner: string; name: string; origin: string }): string {
  const o = SAME_API[e.origin] ?? e.origin;
  return API_JA[`${e.owner ? `${e.owner}.` : ""}${e.name}`] ?? API_JA[`${o}:${e.name}`] ?? API_JA[e.name] ?? "";
}
export function originLabel(origin: string): string {
  if (origin === "js") return "JavaScript の組み込み";
  if (origin === "node") return "Node.js の組み込み";
  return origin;
}
function originDesc(origin: string): string {
  if (origin === "js") return "JavaScript（と TypeScript）に最初から入っているもの。import しなくても使える";
  if (origin === "node") return "Node.js（サーバーで JavaScript を動かす環境）に最初から入っている機能。node: で始まる名前で import する";
  return libDesc(origin) || "ライブラリ（package.json に書いて入れた、ほかの人が作った部品）";
}

/** 場所の一覧から、代表例を選ぶ。テストや自動生成のファイルは後回しにし、なるべく別々のファイルから選ぶ */
export function pickExamples(occ: UsageExample[], n = 5): UsageExample[] {
  const score = (o: UsageExample) => (/\.(test|spec)\.|\/tests?\//.test(o.path) ? 2 : 0) + (/\.gen\.|drizzle\/|\.d\.ts$/.test(o.path) ? 4 : 0) + (o.text.length > 120 ? 1 : 0);
  const sorted = [...occ].sort((a, b) => score(a) - score(b) || a.path.localeCompare(b.path) || a.line - b.line);
  const out: UsageExample[] = [];
  const seen = new Set<string>();
  for (const o of sorted) {
    if (out.length >= n) break;
    if (seen.has(o.path)) continue;
    seen.add(o.path);
    out.push(o);
  }
  for (const o of sorted) {
    if (out.length >= n) break;
    if (!out.includes(o)) out.push(o);
  }
  return out;
}

/** 1 つのファイルの中の、組み込み・ライブラリの名前の使い方（位置と、何か） */
export function apisInText(t: string, tables = memberTables()): { index: number; hit: Hit }[] {
  const { locals, libs } = importsOf(t);
  const out: { index: number; hit: Hit }[] = [];
  const taken = new Set<number>();
  const push = (index: number, hit: Hit) => {
    if (taken.has(index)) return;
    taken.add(index);
    out.push({ index, hit });
  };
  // import の行は数えない
  const body = t.replace(/^\s*import\s[\s\S]*?from\s+["'][^"']+["'];?/gm, (s) => " ".repeat(s.length));
  // ライブラリ: import した名前
  for (const [local, im] of locals) {
    const name = local.replace(/\$/g, "\\$");
    for (const m of body.matchAll(new RegExp(`(?<![\\w$.])${name}\\s*\\.\\s*([A-Za-z_$][\\w$]*)\\s*(?:<[^()]*>)?\\(`, "g")))
      push(m.index!, { origin: im.origin, owner: "", name: m[1]!, display: `${local}.${m[1]}` });
    for (const m of body.matchAll(new RegExp(`(?:\\bnew\\s+|<)?(?<![\\w$.])${name}(?:\\s*(?:<[^()]*>)?\\s*\\(|(?=[\\s/>]))`, "g"))) {
      const isTag = m[0].startsWith("<");
      const isCall = /\($/.test(m[0]);
      if (!isTag && !isCall) continue;
      if (im.ns) continue;
      push(m.index! + (m[0].length - m[0].trimStart().length), { origin: im.origin, owner: "", name: im.imported, display: isTag ? `<${local}>` : local });
    }
  }
  // 組み込み: Owner.name(
  for (const m of body.matchAll(/(?<![\w$.])([A-Z][\w$]*|console|process|performance)\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/g)) {
    if (!STATIC_OWNERS.has(m[1]!) || locals.has(m[1]!)) continue;
    const owner = m[1] === "performance" ? "Performance" : m[1]!;
    push(m.index!, { origin: NODE_OWNERS.has(owner) ? "node" : "js", owner, name: m[2]!, display: `${m[1]}.${m[2]}` });
  }
  // 組み込みの関数と new
  for (const m of body.matchAll(new RegExp(`(?<![\\w$.])(${GLOBAL_FNS.join("|")})\\s*\\(`, "g"))) if (!locals.has(m[1]!)) push(m.index!, { origin: m[1] === "setImmediate" ? "node" : "js", owner: "", name: m[1]!, display: m[1]! });
  for (const m of body.matchAll(new RegExp(`\\bnew\\s+(${NEW_GLOBALS.join("|")})\\b`, "g"))) if (!locals.has(m[1]!)) push(m.index!, { origin: m[1] === "Worker" ? "node" : "js", owner: "", name: m[1]!, display: `new ${m[1]}` });
  // 持ち主を書かないメソッド: このファイルで import しているライブラリのもの → 組み込みのもの
  for (const m of body.matchAll(/\.\s*([A-Za-z_$][\w$]*)\s*\(/g)) {
    const n = m[1]!;
    let hit: Hit | null = null;
    for (const [lib, mem] of tables.lib) if (libs.has(lib) && mem.has(n)) hit = { origin: lib, owner: mem.get(n)!, name: n, display: `.${n}`, guess: true };
    if (!hit && tables.builtin.has(n)) hit = { origin: "js", owner: tables.builtin.get(n)!, name: n, display: `.${n}`, guess: true };
    if (hit) push(m.index!, hit);
  }
  return out.sort((a, b) => a.index - b.index);
}

/** リポジトリ全体を調べる */
export function collectUsage(list: string[], read: (p: string) => string | null): UsageResult {
  const tables = memberTables();
  const syntax = new Map<string, { total: number; occ: UsageExample[] }>();
  const apis = new Map<string, { hit: Hit; count: number; occ: UsageExample[]; displays: Map<string, number> }>();
  for (const path of list) {
    if (!CODE.test(path) || path.includes("node_modules/") || /\.d\.ts$/.test(path)) continue;
    const t = read(path);
    if (t == null || t.length > MAX_SIZE) continue;
    const lineStarts = [0];
    for (let i = 0; i < t.length; i++) if (t[i] === "\n") lineStarts.push(i + 1);
    const lines = t.split("\n");
    const occAt = (index: number): UsageExample => {
      let lo = 0;
      let hi = lineStarts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (lineStarts[mid]! <= index) lo = mid;
        else hi = mid - 1;
      }
      return { path, line: lo + 1, text: (lines[lo] ?? "").trim().slice(0, 200) };
    };
    for (const s of syntaxKeys(t, path)) {
      const e = syntax.get(s.key) ?? syntax.set(s.key, { total: 0, occ: [] }).get(s.key)!;
      e.total++;
      if (e.occ.length < MAX_OCC) e.occ.push(occAt(s.start));
    }
    for (const { index, hit } of apisInText(t, tables)) {
      const key = `${hit.origin}|${hit.owner ? `${hit.owner}.` : ""}${hit.name}`;
      const e = apis.get(key) ?? apis.set(key, { hit, count: 0, occ: [], displays: new Map() }).get(key)!;
      e.count++;
      if (e.occ.length < MAX_OCC) e.occ.push(occAt(index));
      e.displays.set(hit.display, (e.displays.get(hit.display) ?? 0) + 1);
    }
  }
  const out: ApiUse[] = [...apis.entries()]
    .map(([key, e]) => ({
      key,
      origin: e.hit.origin,
      originLabel: originLabel(e.hit.origin),
      owner: e.hit.owner,
      name: e.hit.name,
      display: [...e.displays].sort((a, b) => b[1] - a[1])[0]?.[0] ?? e.hit.name,
      count: e.count,
      ja: apiJa(e.hit),
      ...(e.hit.guess ? { guess: true } : {}),
      examples: pickExamples(e.occ, 3),
    }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  const rank = (o: string) => (o === "js" ? 0 : o === "node" ? 1 : 2);
  const origins = [...new Set(out.map((a) => a.origin))]
    .map((origin) => ({ origin, label: originLabel(origin), desc: originDesc(origin), count: out.filter((a) => a.origin === origin).reduce((n, a) => n + a.count, 0) }))
    .sort((a, b) => rank(a.origin) - rank(b.origin) || b.count - a.count);
  return {
    syntax: Object.fromEntries([...syntax].map(([k, e]) => [k, { total: e.total, examples: pickExamples(e.occ) }])),
    apis: out,
    origins,
  };
}

/** 結果を覚えておき、ファイルが変わったら作り直す */
export function createUsageService(deps: { files: { list(): string[]; read(p: string): { text: string } | object } }) {
  let cache: UsageResult | null = null;
  return {
    get(): UsageResult {
      cache ??= collectUsage(deps.files.list(), (p) => {
        const r = deps.files.read(p);
        return "text" in r ? r.text : null;
      });
      return cache;
    },
    invalidate() {
      cache = null;
    },
  };
}
export type UsageService = ReturnType<typeof createUsageService>;
