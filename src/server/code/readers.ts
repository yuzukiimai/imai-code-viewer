// 読み手: よく使う道具の書き方から、URL の一覧・テーブル・画面を読む。
// - URL（Hono・Express）: .get("/x", …) などの定義と、.route("/p", x)・.use("/p", x)・.basePath("/api") でつないだ接頭辞
// - テーブル（Drizzle・Prisma）: pgTable("name", { … })・mysqlTable・sqliteTable と、schema.prisma の model
// - 画面（ファイルの場所で URL が決まるルーター）: TanStack Router（routes/）・Next.js（app/ の page・pages/）
// - 画面が呼んでいる URL: Hono の RPC（client.users.$get）と、"/api/…" のような文字
// どれも文字の形で読む（型は見ない）。profile.json の readers で、読み方とファイルを決められる。無ければ探す。
import { posix } from "node:path";
import type { EnumInfo, ReadersResult, RouteInfo, RouteMount, ScreenCall, ScreenInfo, TableColumn, TableInfo } from "../../shared/types.ts";
import type { Readers } from "../projects/profile.ts";
import type { Resolver } from "./resolve.ts";

const CODE = /\.(?:[cm]?[jt]sx?)$/;
const TEST = /\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)(__tests__|tests?|testing|fixtures?)\//;
const METHODS = "get|post|put|patch|delete|all";
const lineAt = (text: string, idx: number) => text.slice(0, idx).split("\n").length;
const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const tryRe = (p?: string) => {
  try {
    return p ? new RegExp(p) : null;
  } catch {
    return null;
  }
};

/** その行の直前の // や /** *\/ のコメント */
export function commentAbove(text: string, line: number): string {
  const lines = text.split("\n");
  const out: string[] = [];
  for (let i = line - 2; i >= 0 && out.length < 8; i--) {
    const t = lines[i]!.trim();
    if (!/^(\/\/|\/\*|\*)/.test(t)) break;
    const c = t.replace(/^(\/\/+|\/\*+|\*+\/?)\s?/, "").replace(/\s*\*\/$/, "");
    if (c) out.unshift(c);
  }
  return out.join(" ");
}

type Ctx = { list: string[]; read: (p: string) => string | null; resolver: Resolver; readers: Readers };

export function readAll(ctx: Ctx): ReadersResult {
  const notes: string[] = [];
  const mounts: RouteMount[] = [];
  const routes = readRoutes(ctx, notes, mounts);
  const tables = readTables(ctx);
  const enums = readEnums(ctx);
  const screens = readScreens(ctx, notes);
  const calls = readCalls(ctx, routes);
  return { routes, tables, enums, screens, calls, mounts, notes };
}

/** メソッドと URL から作る説明（コメントが無いとき） */
function autoDesc(method: string, url: string, kind: string): string {
  const segs = url.split("/").filter(Boolean);
  const last = segs.at(-1) ?? "";
  const isItem = last.startsWith(":") || last.startsWith("{");
  const res = [...segs].reverse().find((x) => !x.startsWith(":") && !x.startsWith("{")) ?? "/";
  if (kind === "WebSocket") return `${res} を WebSocket でやり取りする`;
  if (kind === "SSE") return `${res} を SSE で送り続ける`;
  if (method === "GET") return isItem ? `${res} を 1 件返す` : `${res} を返す（一覧など）`;
  if (method === "POST") return `${res} を作る・送る`;
  if (method === "PUT" || method === "PATCH") return `${res} を更新する`;
  if (method === "DELETE") return `${res} を消す`;
  return "";
}

// ---- URL（Hono・Express） ----
function readRoutes({ list, read, resolver, readers }: Ctx, notes: string[], mountsOut: RouteMount[]): RouteInfo[] {
  const only = tryRe(readers.routes?.files);
  const code = list.filter((f) => CODE.test(f) && !TEST.test(f) && !f.includes("node_modules/"));
  const texts = new Map<string, string>();
  for (const f of code) {
    if (only && !only.test(f)) continue;
    const t = read(f);
    if (t === null) continue;
    if (!only && !/from\s*["'](hono|express)(\/[\w-]+)?["']|require\(\s*["']express["']\)/.test(t)) continue;
    texts.set(f, t);
  }
  if (!texts.size) return [];
  // 〇〇Service のクラス（ルートが呼んでいる service を引く）
  const services = new Map<string, { path: string; line: number; comment: string }>();
  for (const f of code) {
    if (!/service/i.test(f)) continue;
    const t = read(f) ?? "";
    for (const m of t.matchAll(/^export\s+(?:default\s+)?class\s+(\w+)/gm)) {
      const line = lineAt(t, m.index!);
      services.set(m[1]!, { path: f, line, comment: commentAbove(t, line) });
    }
  }
  // 名前 → import 先のファイル
  const importsOf = (f: string, t: string) => {
    const m = new Map<string, string>();
    for (const im of t.matchAll(/import\s+(?:type\s+)?(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s*["']([^"']+)["']/g)) {
      const to = resolver.resolve(f, im[3]!);
      if (!to) continue;
      if (im[1]) m.set(im[1], to);
      for (const n of (im[2] ?? "").split(",").map((x) => x.trim().split(/\s+as\s+/).at(-1)!.trim()).filter(Boolean)) m.set(n, to);
    }
    return m;
  };
  // つなぎ（.route・.use）と basePath
  type Mount = { from: string; prefix: string; to: string; local: string | null };
  const mounts: Mount[] = [];
  const basePath = new Map<string, string>();
  for (const [f, t] of texts) {
    const imp = importsOf(f, t);
    const bp = t.match(/\.basePath\(\s*["']([^"']*)["']/);
    if (bp) basePath.set(f, bp[1]!);
    for (const m of t.matchAll(/\.(route|use)\(\s*["'`]([^"'`]*)["'`]\s*,\s*(\w+)/g)) {
      const name = m[3]!;
      const to = imp.get(name);
      if (to && to !== f) {
        mounts.push({ from: f, prefix: m[2]!, to, local: null });
        mountsOut.push({ at: f, line: lineAt(t, m.index!), prefix: m[2]!, file: to });
      }
      else if (!to && m[1] === "route") mounts.push({ from: f, prefix: m[2]!, to: f, local: name });
    }
  }
  // ファイルごとの接頭辞（つないだ元から順に足す）。どこからもつながれていないファイルは、接頭辞なし
  const prefixesOf = (f: string, seen = new Set<string>()): string[] => {
    if (seen.has(f)) return [""];
    seen.add(f);
    const ins = mounts.filter((m) => m.to === f && !m.local);
    const own = basePath.get(f) ?? "";
    if (!ins.length) return [own];
    return ins.flatMap((m) => prefixesOf(m.from, new Set(seen)).map((p) => `${p}${m.prefix}${own}`));
  };
  const out: RouteInfo[] = [];
  for (const [f, t] of texts) {
    const prefixes = prefixesOf(f);
    const defs = [...t.matchAll(new RegExp(`(?:(\\w+)\\s*)?\\.\\s*(${METHODS})\\(\\s*(["'\`])((?:/|\\*)[^"'\`]*)\\3`, "g"))];
    const constOf = (name: string) => t.match(new RegExp(`(?:^|\\n)\\s*(?:export\\s+)?const\\s+${name}\\s*=\\s*["']([^"'\\n]*)["']`))?.[1];
    defs.forEach((m, i) => {
      const method = m[2]!.toUpperCase();
      const sub = m[4]!.replace(/\$\{\s*([A-Za-z_$][\w$]*)\s*\}/g, (all, n) => constOf(n) ?? all);
      const local = mounts.find((x) => x.from === f && x.local && x.local === m[1]);
      const nameStart = m.index! + m[0].indexOf(m[2]!);
      const line = lineAt(t, nameStart);
      const seg = t.slice(m.index!, defs[i + 1]?.index ?? Math.min(t.length, m.index! + 4000));
      const kind = /upgradeWebSocket\(|\.ws\(/.test(seg) ? "WebSocket" : /streamSSE\(|text\/event-stream/.test(seg) ? "SSE" : "";
      const svcVar = seg.match(/\b(\w+Service)\.execute\(/)?.[1] ?? seg.match(/\b(\w+Service)\.\w+\(/)?.[1] ?? "";
      const svcName = svcVar ? svcVar[0]!.toUpperCase() + svcVar.slice(1) : "";
      const svc = svcName ? services.get(svcName) : undefined;
      const lineText = t.split("\n")[line - 1] ?? "";
      const comment = lineText.trim().startsWith(".") || lineText.trim().startsWith(`${m[1] ?? ""}.`) ? commentAbove(t, line) : "";
      // 受け取る入力（validator("json", xSchema)・zValidator(…)）と、返す状態（c.json(…, 404)・c.body(null, 204)・c.status(201)）
      const inputs = [...seg.matchAll(/\b(?:zValidator|validator|validate|sValidator|tbValidator)\(\s*["'](json|query|param|header|form|cookie)["']\s*,\s*([\w$.]+)/g)].map((x) => ({ where: x[1]!, schema: x[2]! }));
      const codes = [...new Set([...seg.matchAll(/\bc\.(?:json|body|text|newResponse)\([^;]*?,\s*(\d{3})\s*[,)]|\bc\.status\(\s*(\d{3})\s*\)|\bres\.status\(\s*(\d{3})\s*\)/g)].map((x) => Number(x[1] ?? x[2] ?? x[3])))];
      // 成功の数が書いていなければ 200
      const statuses = (codes.some((c) => c < 300) ? codes : [200, ...codes]).sort();
      for (const p of prefixes) {
        const url = `${p}${local ? local.prefix : ""}${sub === "/" ? "" : sub}`.replace(/\/{2,}/g, "/") || "/";
        const desc = svc?.comment || comment || autoDesc(method, url, kind);
        out.push({
          method,
          url,
          kind,
          desc,
          descFrom: svc?.comment ? "service のコメント" : comment ? "ルートのコメント" : "URL から作った説明",
          file: f,
          line,
          service: svcName ? { name: svcName, path: svc?.path ?? "", line: svc?.line ?? 0 } : null,
          inputs,
          statuses: kind ? [] : statuses,
        });
      }
    });
  }
  if (!out.length) notes.push("URL の定義（.get(\"/…\") など）が見つかりませんでした");
  return out.sort((a, b) => a.url.localeCompare(b.url) || a.method.localeCompare(b.method));
}

// ---- テーブル（Drizzle・Prisma） ----
/** 深さ 0 のカンマで分ける（文字列の中は数えない） */
function splitTop(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let q = "";
  let cur = "";
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (q) {
      if (c === "\\") (cur += c + (body[i + 1] ?? "")), i++;
      else {
        if (c === q) q = "";
        cur += c;
      }
      continue;
    }
    if (c === '"' || c === "'" || c === "`") q = c;
    else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    if (c === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

/** 開きかっこ（open の位置）に対応する閉じかっこの位置 */
/** open の位置のカッコに合う、閉じるカッコの位置（文字列の中は数えない） */
export function closeOf(t: string, open: number): number {
  let depth = 0;
  let q = "";
  for (let i = open; i < t.length; i++) {
    const c = t[i]!;
    if (q) {
      if (c === "\\") i++;
      else if (c === q) q = "";
      continue;
    }
    if (c === '"' || c === "'" || c === "`") q = c;
    else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c) && --depth === 0) return i;
  }
  return t.length;
}

function readTables({ list, read, readers }: Ctx): TableInfo[] {
  const only = tryRe(readers.tables?.files);
  const out: TableInfo[] = [];
  for (const f of list) {
    if (f.includes("node_modules/") || TEST.test(f)) continue;
    if (only && !only.test(f)) continue;
    if (/\.prisma$/.test(f)) {
      out.push(...prismaTables(f, read(f) ?? ""));
      continue;
    }
    if (!CODE.test(f)) continue;
    const t = read(f) ?? "";
    if (!/(pg|mysql|sqlite)Table\(/.test(t)) continue;
    const vars = new Map<string, string>();
    const found: TableInfo[] = [];
    for (const m of t.matchAll(/(?:export\s+)?const\s+(\w+)\s*=\s*(?:pg|mysql|sqlite)Table\(\s*["'`]([\w.-]+)["'`]\s*,\s*(?:\([^)]*\)\s*=>\s*\(?\s*)?\{/g)) {
      const open = m.index! + m[0].length - 1;
      const close = closeOf(t, open);
      const line = lineAt(t, m.index!);
      vars.set(m[1]!, m[2]!);
      const columns: TableColumn[] = [];
      let pos = open + 1;
      for (const piece of splitTop(t.slice(open + 1, close))) {
        // 前に付いたコメントは飛ばす（列のコメントは commentAbove で読む）
        const body = piece.replace(/^(?:\s*(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/))*\s*/, "");
        const start = pos + (piece.length - body.length);
        pos += piece.length + 1;
        const pm = body.trim().match(/^["']?(\w+)["']?\s*:\s*([\w$]+)\(\s*(?:["'`]([\w.-]+)["'`])?/);
        if (!pm) continue;
        const pline = lineAt(t, start);
        const ref = piece.match(/\.references\(\s*\(\)\s*=>\s*(\w+)\.(\w+)/);
        columns.push({
          name: pm[1]!,
          column: pm[3] ?? pm[1]!.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`),
          type: pm[2]!,
          pk: /\.primaryKey\(/.test(piece),
          notNull: /\.notNull\(/.test(piece) || /\.primaryKey\(/.test(piece),
          unique: /\.unique\(/.test(piece),
          hasDefault: /\.default(?:Now|Random|Fn)?\(|\.\$default/.test(piece) || /^serial|^bigserial/.test(pm[2]!),
          ref: ref ? { table: ref[1]!, col: ref[2]! } : null,
          comment: commentAbove(t, pline),
          line: pline,
        });
      }
      found.push({ name: m[2]!, var: m[1]!, file: f, line, comment: commentAbove(t, line), columns });
    }
    for (const tb of found) for (const c of tb.columns) if (c.ref) c.ref.table = vars.get(c.ref.table) ?? c.ref.table;
    out.push(...found);
  }
  return out;
}

/** 列挙型: Drizzle の pgEnum("name", ["a", "b"])・mysqlEnum と、Prisma の enum */
function readEnums({ list, read, readers }: Ctx): EnumInfo[] {
  const only = tryRe(readers.tables?.files);
  const out: EnumInfo[] = [];
  for (const f of list) {
    if (f.includes("node_modules/") || TEST.test(f) || (only && !only.test(f))) continue;
    if (/\.prisma$/.test(f)) {
      const t = read(f) ?? "";
      for (const m of t.matchAll(/^enum\s+(\w+)\s*\{([^}]*)\}/gm)) out.push({ name: m[1]!, values: m[2]!.split(/\s+/).filter((x) => /^\w+$/.test(x)), file: f, line: lineAt(t, m.index!) });
      continue;
    }
    if (!CODE.test(f)) continue;
    const t = read(f) ?? "";
    if (!/(pg|mysql)Enum\(/.test(t)) continue;
    for (const m of t.matchAll(/(?:pg|mysql)Enum\(\s*["'`]([\w.-]+)["'`]\s*,\s*\[([^\]]*)\]/g)) out.push({ name: m[1]!, values: [...m[2]!.matchAll(/["'`]([^"'`]+)["'`]/g)].map((x) => x[1]!), file: f, line: lineAt(t, m.index!) });
  }
  return out;
}

function prismaTables(f: string, t: string): TableInfo[] {
  const out: TableInfo[] = [];
  for (const m of t.matchAll(/^model\s+(\w+)\s*\{/gm)) {
    const open = m.index! + m[0].length - 1;
    const close = closeOf(t, open);
    const body = t.slice(open + 1, close);
    const line = lineAt(t, m.index!);
    const columns: TableColumn[] = [];
    let off = open + 1;
    for (const l of body.split("\n")) {
      const cm = l.trim().match(/^(\w+)\s+(\w+)(\[\]|\?)?\s*(.*)$/);
      const pline = lineAt(t, off);
      off += l.length + 1;
      if (!cm || cm[1]!.startsWith("@@")) continue;
      const rel = cm[4]!.match(/@relation\([^)]*references:\s*\[(\w+)\]/);
      if (cm[3] === "[]" || (/^[A-Z]/.test(cm[2]!) && !rel && !/^(String|Int|BigInt|Float|Decimal|Boolean|DateTime|Json|Bytes)$/.test(cm[2]!))) continue;
      columns.push({
        name: cm[1]!,
        column: cm[4]!.match(/@map\(\s*"([^"]+)"/)?.[1] ?? cm[1]!,
        type: cm[2]!,
        pk: /@id\b/.test(cm[4]!),
        notNull: cm[3] !== "?",
        unique: /@unique\b/.test(cm[4]!),
        hasDefault: /@default\(/.test(cm[4]!),
        ref: rel ? { table: cm[2]!, col: rel[1]! } : null,
        comment: commentAbove(t, pline),
        line: pline,
      });
    }
    out.push({ name: body.match(/@@map\(\s*"([^"]+)"/)?.[1] ?? m[1]!, var: m[1]!, file: f, line, comment: commentAbove(t, line), columns });
  }
  return out;
}

// ---- 画面（ファイルの場所で URL が決まるルーター） ----
function readScreens({ list, read, readers }: Ctx, notes: string[]): ScreenInfo[] {
  const set = new Set(list);
  const cfg = readers.screens ?? {};
  let use = cfg.use;
  let dir = cfg.dir?.replace(/\/$/, "");
  if (!use) {
    const gen = list.find((f) => /(^|\/)routeTree\.gen\.ts$/.test(f) && !f.includes("node_modules/"));
    const hasNext = list.some((f) => /(^|\/)next\.config\.[cm]?[jt]s$/.test(f));
    if (gen) (use = "tanstack"), (dir ??= posix.join(dirOf(gen), "routes"));
    else if (hasNext && list.some((f) => /(^|\/)app\/(.*\/)?page\.[jt]sx?$/.test(f))) use = "next-app";
    else if (hasNext) use = "next-pages";
  }
  if (!use) return [];
  const firstComment = (f: string) => (read(f) ?? "").split("\n").find((l) => /^\s*\/\//.test(l))?.replace(/^\s*\/\/\s?/, "") ?? "";
  const out: ScreenInfo[] = [];
  if (use === "tanstack") {
    const root = `${dir ?? "src/routes"}/`;
    for (const f of list.filter((x) => x.startsWith(root) && /\.[jt]sx?$/.test(x) && !TEST.test(x))) {
      const rel = f.slice(root.length).replace(/\.[jt]sx?$/, "");
      // ファイルの名前の . は / と同じ（posts.$id.tsx → /posts/:id）。_ で始まる段は URL に出ない（外枠）
      const segs = rel.split(/[/.]/).filter((x) => !/^_/.test(x) && !/^\(.*\)$/.test(x));
      const layout = /(^|\/)route$/.test(rel) || /(^|[/.])_[^/.]+$/.test(rel);
      const path0 = `/${segs.filter((x) => x !== "index" && x !== "route").map((x) => (x.startsWith("$") ? `:${x.slice(1) || "rest"}` : x)).join("/")}`.replace(/\/$/, "") || "/";
      const url = rel === "__root" ? "（すべての画面の外枠）" : layout ? `${path0}（外枠）` : path0;
      out.push({ url, file: f, comment: firstComment(f), layout: layout || rel === "__root" });
    }
  } else if (use === "next-app") {
    const roots = dir ? [`${dir}/`] : ["app/", "src/app/"].filter((r) => list.some((f) => f.startsWith(r)));
    for (const root of roots) {
      for (const f of list.filter((x) => x.startsWith(root) && /(^|\/)(page|layout)\.[jt]sx?$/.test(x))) {
        const segs = f.slice(root.length).split("/").slice(0, -1).filter((x) => !/^\(.*\)$/.test(x) && !x.startsWith("@"));
        const path0 = `/${segs.map((x) => x.replace(/^\[\[?\.{3}(\w+)\]\]?$/, ":$1*").replace(/^\[(\w+)\]$/, ":$1")).join("/")}`.replace(/\/$/, "") || "/";
        const layout = /layout\.[jt]sx?$/.test(f);
        out.push({ url: layout ? `${path0}（外枠）` : path0, file: f, comment: firstComment(f), layout });
      }
    }
  } else if (use === "next-pages") {
    const roots = dir ? [`${dir}/`] : ["pages/", "src/pages/"].filter((r) => list.some((f) => f.startsWith(r)));
    for (const root of roots) {
      for (const f of list.filter((x) => x.startsWith(root) && /\.[jt]sx?$/.test(x) && !x.startsWith(`${root}api/`))) {
        const rel = f.slice(root.length).replace(/\.[jt]sx?$/, "");
        if (/^_(app|document|error)$/.test(rel)) {
          out.push({ url: "（すべての画面の外枠）", file: f, comment: firstComment(f), layout: true });
          continue;
        }
        const path0 = `/${rel.split("/").filter((x) => x !== "index").map((x) => x.replace(/^\[\.{3}(\w+)\]$/, ":$1*").replace(/^\[(\w+)\]$/, ":$1")).join("/")}`.replace(/\/$/, "") || "/";
        out.push({ url: path0, file: f, comment: firstComment(f), layout: false });
      }
    }
  }
  if (!out.length) notes.push(`画面のファイルが見つかりませんでした（${use}${dir ? `・${dir}` : ""}）`);
  return out.filter((x) => set.has(x.file)).sort((a, b) => a.url.localeCompare(b.url));
}

// ---- 画面が呼んでいる URL ----
/** URL がルートに当てはまるか。:id のような変わる部分は、どちらの側でも何にでも当てはまる */
export function urlMatch(a: string, b: string): boolean {
  const x = a.replace(/\/$/, "").split("/");
  const y = b.replace(/\/$/, "").split("/");
  return x.length === y.length && x.every((s, i) => s === y[i] || s.startsWith(":") || y[i]!.startsWith(":"));
}

/** 文の中の、サーバーを呼ぶ書き方（Hono の RPC・"/api/…" のような文字）。index は文の中の位置。client は RPC のクライアントの変数名（正規表現） */
export function callsInText(t: string, client = "\\w+"): { method: string; url: string; index: number }[] {
  const found: { method: string; url: string; index: number }[] = [];
  // Hono の RPC: client.api.users[":id"].$get(
  for (const m of t.matchAll(new RegExp(`\\b(?:${client})((?:\\s*\\.\\s*[\\w$]+|\\s*\\[\\s*["'][^"']+["']\\s*\\])+?)\\s*\\.\\s*\\$(get|post|put|patch|delete)\\b`, "g"))) {
    const segs = [...m[1]!.matchAll(/\.\s*([\w$]+)|\[\s*["']([^"']+)["']\s*\]/g)].map((x) => x[1] ?? x[2]);
    found.push({ method: m[2]!.toUpperCase(), url: `/${segs.join("/")}`, index: m.index! });
  }
  // "/api/users/${id}" のような文字
  for (const m of t.matchAll(/[`"'](\/[\w-]+(?:\/[^`"'\s?#]*)?)[`"'?#]/g)) {
    const after = t.slice(m.index!, m.index! + 300);
    const method = after.match(/method:\s*["'](\w+)["']/)?.[1]?.toUpperCase() ?? "";
    found.push({ method, url: m[1]!.replace(/\$\{[^}]*\}/g, ":p"), index: m.index! });
  }
  return found;
}

/** 呼んでいる URL に合うルート。無ければ undefined（"/" だけのものなどは数えない） */
export function routeOfCall(c: { method: string; url: string }, routes: RouteInfo[]): RouteInfo | undefined {
  const r = routes.find((x) => urlMatch(c.url, x.url) && (!c.method || c.method === x.method)) ?? (c.url.split("/").length > 2 ? routes.find((x) => urlMatch(c.url, x.url)) : undefined);
  return r && r.url !== "/" && r.url !== "*" ? r : undefined;
}

function readCalls({ list, read, readers }: Ctx, routes: RouteInfo[]): Record<string, ScreenCall[]> {
  if (!routes.length) return {};
  const routeFiles = new Set(routes.map((r) => r.file));
  const client = readers.client ?? "\\w+";
  const out: Record<string, ScreenCall[]> = {};
  for (const f of list) {
    if (!CODE.test(f) || TEST.test(f) || routeFiles.has(f) || f.includes("node_modules/")) continue;
    const t = read(f);
    if (!t) continue;
    const found = callsInText(t, client);
    const calls: ScreenCall[] = [];
    for (const c of found) {
      const r = routeOfCall(c, routes);
      if (!r || calls.some((x) => x.method === r.method && x.url === r.url)) continue;
      calls.push({ method: r.method, url: r.url, from: f });
    }
    if (calls.length) out[f] = calls;
  }
  return out;
}
