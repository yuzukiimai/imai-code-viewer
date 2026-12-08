// ホバーの「部品の出どころ（DI）」。コンストラクターで受け取る部品（service が使う repository など）について、
// どこで new して何を渡しているか・型（interface か クラスか）・実際に動くクラス（interface の実装）・テストで偽物を渡している数。
// TypeScript のコンパイラ API は使わず、言語サーバーの定義・参照・実装と、文字で読むカッコの中身で調べる
import type { DiInfo, NavLocation, NavResult } from "../../shared/types.ts";

type Locate = (kind: "definition" | "implementation" | "references", path: string, line: number, col: number) => Promise<NavResult>;
type Deps = { locate: Locate; read: (path: string) => string | null; isTest: (path: string) => boolean };

const OPEN: Record<string, string> = { "(": ")", "[": "]", "{": "}", "<": ">" };

/** 行・桁（1 から）→ 文字の位置 */
export function offsetOf(text: string, line: number, col: number): number {
  let off = 0;
  for (let l = 1; l < line; l++) {
    const n = text.indexOf("\n", off);
    if (n < 0) return text.length;
    off = n + 1;
  }
  return off + col - 1;
}
/** 文字の位置 → 行・桁（1 から） */
export function posOf(text: string, offset: number): { line: number; col: number } {
  const before = text.slice(0, offset);
  const line = before.split("\n").length;
  return { line, col: offset - (before.lastIndexOf("\n") + 1) + 1 };
}

/** start の開きカッコの、組の閉じカッコの位置。文字列とコメントは飛ばす。< > は => を数えない */
export function closeOf(text: string, start: number): number {
  const stack: string[] = [];
  for (let i = start; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"' || c === "'" || c === "`") {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === "\\") i++;
      continue;
    }
    if (c === "/" && text[i + 1] === "/") {
      i = text.indexOf("\n", i);
      if (i < 0) return -1;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2) + 1;
      if (i <= 0) return -1;
      continue;
    }
    if (c === ">" && text[i - 1] === "=") continue;
    if (OPEN[c]) stack.push(OPEN[c]);
    else if (c === stack.at(-1)) {
      stack.pop();
      if (!stack.length) return i;
    } else if (c === ")" || c === "]" || c === "}") return -1;
  }
  return -1;
}

/** カッコの中（start は開きカッコ）を、一番外のカンマで分ける。それぞれの始まりの位置と文字 */
export function splitArgs(text: string, start: number): { at: number; text: string }[] {
  const end = closeOf(text, start);
  if (end < 0) return [];
  const out: { at: number; text: string }[] = [];
  let from = start + 1;
  for (let i = start + 1; i <= end; i++) {
    const c = text[i]!;
    if (OPEN[c] && !(c === "<" && !/[\w$>\])]\s*$/.test(text.slice(Math.max(start, i - 40), i)))) {
      const e = closeOf(text, i);
      if (e > 0) i = e;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      for (i++; i < end && text[i] !== c; i++) if (text[i] === "\\") i++;
      continue;
    }
    if (c === "," || i === end) {
      const raw = text.slice(from, i);
      const lead = raw.length - raw.trimStart().length;
      if (raw.trim()) out.push({ at: from + lead, text: raw.trim() });
      from = i + 1;
    }
  }
  return out;
}

/** その位置が、コンストラクターの引数の名前か。そうなら、クラスの名前と位置・何番目か・型の文字と位置 */
export function ctorParamAt(text: string, offset: number): { cls: string; clsAt: number; index: number; name: string; type: string; typeAt: number } | null {
  const before = text.slice(0, offset);
  const ctor = [...before.matchAll(/\bconstructor\s*\(/g)].at(-1);
  if (!ctor) return null;
  const open = ctor.index! + ctor[0].length - 1;
  const args = splitArgs(text, open);
  const close = closeOf(text, open);
  if (close < offset) return null;
  const index = args.findIndex((a) => offset >= a.at && offset < a.at + a.text.length);
  if (index < 0) return null;
  const a = args[index]!;
  // 修飾（private readonly など）とデコレーター（@Inject() など）を除いた名前
  const m = a.text.match(/^(?:@[\w$.]+(?:\([^)]*\))?\s*)*(?:(?:public|private|protected|readonly|override)\s+)*([A-Za-z_$][\w$]*)\s*\??\s*(?::\s*)?/);
  if (!m) return null;
  const nameAt = a.at + a.text.indexOf(m[1]!, a.text.indexOf(m[1]!) >= 0 ? 0 : 0);
  if (offset < nameAt || offset > nameAt + m[1]!.length) return null;
  let type = "";
  let typeAt = -1;
  if (/:\s*$/.test(m[0])) {
    const rest = a.text.slice(m[0].length);
    // 型は = の前まで（既定値は型ではない）
    const eq = rest.search(/\s=\s|=(?!>)/);
    type = (eq >= 0 ? rest.slice(0, eq) : rest).trim();
    typeAt = a.at + m[0].length;
  }
  const cls = [...text.slice(0, ctor.index).matchAll(/\bclass\s+([A-Za-z_$][\w$]*)/g)].at(-1);
  if (!cls) return null;
  return { cls: cls[1]!, clsAt: cls.index! + cls[0].length - cls[1]!.length, index, name: m[1]!, type: type.replace(/\s+/g, " "), typeAt };
}

/** 型の文字から、中の部品の名前を取り出す。Pick<I, "a"> なら使うメソッドだけ、Record<K, I> なら名前ごとの入れ物 */
export function unwrapType(type: string): { name: string; at: number; picked: string; keyed: string } {
  let at = 0;
  let t = type;
  let picked = "";
  let keyed = "";
  for (;;) {
    const m = t.match(/^(Pick|Omit|Readonly|Partial|Record)\s*</);
    if (!m) break;
    const args = splitArgs(t, m[0].length - 1);
    if (!args.length) break;
    if (m[1] === "Pick" && args[1]) picked = args[1].text.replace(/["'\s]/g, "").split("|").filter(Boolean).join("・");
    const inner = m[1] === "Record" ? args[1] : args[0];
    if (m[1] === "Record") keyed = args[0]!.text;
    if (!inner) break;
    at += inner.at;
    t = inner.text;
  }
  const name = t.match(/^[A-Za-z_$][\w$.]*/)?.[0] ?? "";
  return { name, at, picked, keyed };
}

/** その場所にある宣言が、クラス・interface・型のどれか（その行の文字で見る） */
function declKind(read: Deps["read"], loc: NavLocation, name: string): "class" | "interface" | "type" {
  const line = (read(loc.path) ?? "").split("\n")[loc.line - 1] ?? "";
  const n = name.split(".").at(-1)!;
  if (new RegExp(`\\binterface\\s+${n}\\b`).test(line)) return "interface";
  if (new RegExp(`\\bclass\\s+${n}\\b`).test(line)) return "class";
  return "type";
}

/** その位置を含むクラスの名前と、宣言の行 */
function classAt(text: string, offset: number): { name: string; line: number } | null {
  const m = [...text.slice(0, offset + 200).matchAll(/\bclass\s+([A-Za-z_$][\w$]*)/g)].filter((x) => x.index! <= offset + 80).at(-1);
  return m ? { name: m[1]!, line: posOf(text, m.index!).line } : null;
}

export async function diInfo(deps: Deps, path: string, line: number, col: number): Promise<DiInfo | null> {
  if (!/\.[cm]?[jt]sx?$/.test(path)) return null;
  const defs = await deps.locate("definition", path, line, col).catch(() => null);
  if (!defs || defs.by !== "lsp") return null;
  const def = defs.locations.find((l) => l.inProject);
  if (!def) return null;
  const dtext = deps.read(def.path);
  if (!dtext) return null;
  const p = ctorParamAt(dtext, offsetOf(dtext, def.line, def.col));
  if (!p) return null;

  // new している所と、そこで渡しているもの
  const c = posOf(dtext, p.clsAt);
  const refs = await deps.locate("references", def.path, c.line, c.col).catch(() => null);
  const sites: DiInfo["sites"] = [];
  let testSites = 0;
  for (const r of refs?.locations ?? []) {
    if (!r.inProject) continue;
    const t = deps.read(r.path);
    if (!t) continue;
    const off = offsetOf(t, r.line, r.col);
    if (!/\bnew\s+$/.test(t.slice(Math.max(0, off - 20), off))) continue;
    if (deps.isTest(r.path)) {
      testSites++;
      continue;
    }
    const after = t.slice(off + p.cls.length);
    const paren = after.match(/^\s*(?:<[^()]*>)?\s*\(/);
    const arg = paren ? splitArgs(t, off + p.cls.length + paren[0].length - 1)[p.index] : undefined;
    if (sites.length < 5)
      sites.push({
        path: r.path,
        line: arg ? posOf(t, arg.at).line : r.line,
        text: arg ? arg.text.replace(/\s+/g, " ").slice(0, 100) : "",
      });
  }

  // 型。Pick<I, …> などで包んでいれば、中の I を見る
  let type: DiInfo["type"] = p.type ? { kind: "other", name: p.type.slice(0, 80) } : null;
  const impls: DiInfo["impls"] = [];
  const u = p.type ? unwrapType(p.type) : null;
  if (u?.name) {
    const tp = posOf(dtext, p.typeAt + u.at + u.name.length - 1);
    const tdefs = await deps.locate("definition", def.path, tp.line, tp.col).catch(() => null);
    const td = tdefs?.by === "lsp" ? tdefs.locations.find((l) => l.inProject) : undefined;
    if (td) {
      const where = { name: u.name, path: td.path, line: td.line };
      const kind = declKind(deps.read, td, u.name);
      type = { kind, ...where };
      if (kind === "class") impls.push(where);
      if (kind === "interface") {
        const ims = await deps.locate("implementation", td.path, td.line, td.col).catch(() => null);
        for (const im of ims?.by === "lsp" ? ims.locations : []) {
          if (!im.inProject || deps.isTest(im.path)) continue;
          const t = deps.read(im.path);
          const k = t && classAt(t, offsetOf(t, im.line, im.col));
          if (!k || impls.some((x) => x.path === im.path && x.name === k.name)) continue;
          impls.push({ name: k.name, path: im.path, line: k.line });
        }
      }
    }
  }
  return { cls: p.cls, param: p.name, picked: u?.picked ?? "", keyed: u?.keyed ?? "", type, impls: impls.slice(0, 8), sites, testSites };
}
