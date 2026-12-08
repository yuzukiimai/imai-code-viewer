// JS・TS のファイルの「このファイルは何か」を、字句（tokenize.ts）の並びから集める
// （TypeScript のコンパイラ API は使わない）。推測はせず、コードに書いてあることだけを使う。
// - ファイルの説明のコメント（最初の import より前のコメント。無ければ、最初のコードの前に空行で離して書いたコメント）
// - 中心になる export（ファイル名と同じ名前。無ければ、値の export が 1 つだけのとき、それ）
// - いちばん外側の宣言（関数・クラスとそのメンバー・型・定数など）と、その直前のコメント
// - import（名前と、型としてしか使っていない名前）・export … from・import()・new URL("./x", import.meta.url)
// 構文木は作らないので、見分けを外すことがある（型だけの名前の見分けなど）。画面ではそう断る。
import { tokenize, type Token } from "./tokenize.ts";

export type OutlineImport = {
  spec: string;
  /** 持ってきた名前（default は名前、* as X は「* as X」） */
  names: string[];
  /** そのうち、型としてしか使っていない名前 */
  typeNames: string[];
  /** import type / export type */
  typeOnly: boolean;
  kind: "import" | "reexport" | "dynamic" | "worker";
  line: number;
  endLine: number;
};

export type OutlineMember = { kind: "コンストラクター" | "メソッド" | "プロパティ"; name: string; params?: string; async?: boolean; private?: boolean; line: number; comment: string };

export type OutlineDecl = {
  kind: string;
  name: string;
  params?: string;
  async?: boolean;
  exported: boolean;
  line: number;
  comment: string;
  members?: OutlineMember[];
  extends?: string;
  implements?: string[];
};

export type TsOutline = {
  /** ファイルの説明のコメント */
  comment: string;
  commentLine: number;
  /** コメントがファイル全体のもの（file）か、中心の export のもの（その名前）か */
  commentOf: string;
  main: { kind: string; name: string; line: number } | null;
  decls: OutlineDecl[];
  moreDecls: number;
  imports: OutlineImport[];
  lines: number;
};

const MAX_COMMENT = 400;
const MAX_DECLS = 60;
const MAX_MEMBERS = 40;
const LINT = /^(biome-ignore|eslint|@ts-|prettier-ignore|istanbul|c8 )/;
const OPEN = new Set(["(", "[", "{", "${"]);
const CLOSE = new Set([")", "]", "}"]);
const STARTERS = new Set(["import", "export", "function", "class", "interface", "type", "enum", "const", "let", "var", "declare", "abstract", "async", "namespace", "module", "@"]);
/** この字句で行が終わっていたら、次の行は続き（クラスのメンバーを分けるときに使う） */
const CONTINUE = new Set(["=", "(", ",", ".", "?.", ":", "=>", "|", "&", "?", "+", "-", "<", "[", "{", "&&", "||", "??", "extends", "implements", "new", "return", "await"]);
const MEMBER_MODS = new Set(["public", "private", "protected", "static", "readonly", "async", "abstract", "override", "declare", "accessor"]);

export const isJsLike = (path: string) => /\.(?:[cm]?[jt]sx?)$/i.test(path);

/** "channel-id-audio" と "ChannelIdAudio" を同じとみなす */
const norm = (s: string) => s.replace(/[-_.]/g, "").toLowerCase();
const clip = (s: string, n = MAX_COMMENT) => (s.length > n ? `${s.slice(0, n)}…` : s);

export function cleanComment(raw: string): string {
  return raw
    .split("\n")
    .map((l) =>
      l
        .trim()
        .replace(/^\/\*\*?|\*\/$/g, "")
        .replace(/^\/\/+\s?|^\*\s?/, "")
        .trim(),
    )
    .filter((l) => l && !LINT.test(l) && !/^@(param|returns?|example)\b/.test(l))
    .join("\n")
    .trim();
}

export function outlineTs(path: string, text: string): TsOutline {
  const all = tokenize(text, { jsx: /\.(tsx|jsx|js|mjs|cjs)$/i.test(path) });
  const toks = all.filter((t) => t.kind !== "comment");
  const comments = all.filter((t) => t.kind === "comment");
  const lineStarts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") lineStarts.push(i + 1);
  const lineOf = (pos: number) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid]! <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };

  // 字句ごとの深さ（その字句を読む前の深さ）
  const dep: number[] = [];
  let d = 0;
  for (const t of toks) {
    if (t.kind === "punct" && CLOSE.has(t.text)) d = Math.max(0, d - 1);
    dep.push(d);
    if (t.kind === "punct" && OPEN.has(t.text)) d++;
  }
  const closeOf = (i: number) => {
    for (let k = i + 1; k < toks.length; k++) if (dep[k] === dep[i] && toks[k]!.kind === "punct" && CLOSE.has(toks[k]!.text)) return k;
    return toks.length - 1;
  };
  const textOf = (a: number, b: number) => (a < b ? text.slice(toks[a]!.start, toks[b - 1]!.end).replace(/\s+/g, " ") : "");

  /** 深さ base の所で、文（メンバー）に分ける */
  const split = (from: number, to: number, base: number): [number, number][] => {
    const out: [number, number][] = [];
    let s = from;
    for (let k = from + 1; k < to; k++) {
      if (dep[k] !== base) continue;
      const prev = toks[k - 1]!;
      const t = toks[k]!;
      const ended = prev.text === ";" || (prev.text === "}" && dep[k - 1] === base);
      const starts =
        base === 0
          ? (t.kind === "word" || t.text === "@") && STARTERS.has(t.text)
          : (t.kind === "word" || t.kind === "private" || t.text === "@" || t.text === "[" || t.text === "*") && !CONTINUE.has(prev.text);
      // 同じ行でも、} で閉じた後に次のメンバーが始まれば分ける（constructor() {} async load() {}）。} as X は続き
      const sameLine = base > 0 && ended && starts && t.text !== "as" && t.text !== "satisfies";
      if (prev.text === ";" || sameLine || (t.nl && (ended || starts))) {
        if (k > s) out.push([s, k]);
        s = k;
      }
    }
    if (to > s) out.push([s, to]);
    return out.filter(([a, b]) => !(b - a === 1 && toks[a]!.text === ";"));
  };

  /** 宣言の直前に続けて書いたコメント（空行で離れたものは含めない） */
  const commentBefore = (pos: number, after: number): { text: string; line: number } | null => {
    const before = comments.filter((c) => c.end <= pos && c.start >= after);
    const out: Token[] = [];
    let end = pos;
    for (let i = before.length - 1; i >= 0; i--) {
      const c = before[i]!;
      if ((text.slice(c.end, end).match(/\n/g) ?? []).length > 1) break;
      out.unshift(c);
      end = c.start;
    }
    const s = cleanComment(out.map((c) => c.text).join("\n"));
    return s ? { text: clip(s), line: lineOf(out[0]!.start) } : null;
  };

  const stmts = split(0, toks.length, 0);
  const imports: OutlineImport[] = [];
  const decls: (OutlineDecl & { node: [number, number] })[] = [];
  const exportedNames = new Set<string>();
  const importStmts = new Set<number>();
  const typeStmts: [number, number][] = [];
  let prevEnd = 0;

  for (const [s, e] of stmts) {
    const startPos = toks[s]!.start;
    const c = commentBefore(startPos, prevEnd);
    prevEnd = toks[e - 1]!.end;
    let i = s;
    while (i < e && toks[i]!.text === "@") {
      // デコレーター（@x や @x(…)）は飛ばす
      i += 2;
      while (i < e && toks[i]!.text === ".") i += 2;
      if (toks[i]?.text === "(") i = closeOf(i) + 1;
    }
    const w = (k: number) => toks[k]?.text ?? "";
    const line = lineOf(toks[i]?.start ?? startPos);
    const endLine = lineOf(toks[e - 1]!.end);

    // ---- import ----
    if (w(i) === "import" && w(i + 1) !== "(" && w(i + 1) !== ".") {
      importStmts.add(s);
      const strIdx = indexWhere(toks, i, e, (t) => t.kind === "string");
      if (strIdx < 0) continue;
      const spec = unquote(toks[strIdx]!.text);
      const typeOnly = w(i + 1) === "type" && w(i + 2) !== "," && w(i + 2) !== "from";
      const clauseEnd = strIdx - (w(strIdx - 1) === "from" ? 1 : 0);
      const names: string[] = [];
      const typeNames: string[] = [];
      const typeKw = new Set<string>();
      let k = i + 1 + (typeOnly ? 1 : 0);
      while (k < clauseEnd) {
        const t = toks[k]!;
        if (t.text === "*" && w(k + 1) === "as") {
          names.push(`* as ${w(k + 2)}`);
          k += 3;
        } else if (t.text === "{") {
          const close = closeOf(k);
          for (const [a, b] of commaParts(toks, k + 1, close)) {
            let p = a;
            const isType = w(p) === "type" && b - a > 1;
            if (isType) p++;
            const asAt = indexWhere(toks, p, b, (x) => x.text === "as");
            const local = asAt >= 0 ? w(asAt + 1) : w(p);
            if (!local) continue;
            names.push(local);
            if (isType) typeKw.add(local);
          }
          k = close + 1;
        } else if (t.kind === "word") {
          names.push(t.text);
          k++;
        } else k++;
      }
      for (const n of names) if (typeOnly || typeKw.has(n)) typeNames.push(n);
      imports.push({ spec, names, typeNames, typeOnly, kind: "import", line, endLine });
      continue;
    }

    // ---- export ----
    let exported = false;
    let isDefault = false;
    if (w(i) === "export") {
      exported = true;
      i++;
      // export … from "x"（まとめて export し直す）
      const fromIdx = indexWhere(toks, i, e, (t) => t.text === "from");
      if (fromIdx >= 0 && toks[fromIdx + 1]?.kind === "string" && (w(i) === "{" || w(i) === "*" || w(i) === "type")) {
        importStmts.add(s);
        imports.push({ spec: unquote(toks[fromIdx + 1]!.text), names: [], typeNames: [], typeOnly: w(i) === "type", kind: "reexport", line, endLine });
        continue;
      }
      // export { a, b as c }
      if (w(i) === "{") {
        for (const [a, b] of commaParts(toks, i + 1, closeOf(i))) {
          const p = w(a) === "type" && b - a > 1 ? a + 1 : a;
          exportedNames.add(w(p));
        }
        continue;
      }
      if (w(i) === "default") {
        isDefault = true;
        i++;
      }
      if (w(i) === "=") {
        // export = x（CommonJS の形）
        decls.push({ kind: "export default", name: clip(textOf(i + 1, e).replace(/;$/, ""), 40), exported: true, line, comment: c?.text ?? "", node: [s, e] });
        continue;
      }
    }
    let isAsync = false;
    while (["declare", "abstract", "async"].includes(w(i))) {
      if (w(i) === "async") isAsync = true;
      i++;
    }
    const base = { exported, line, comment: c?.text ?? "", node: [s, e] as [number, number] };

    if (w(i) === "function") {
      let k = i + 1;
      if (w(k) === "*") k++;
      const name = toks[k]?.kind === "word" ? w(k) : "default";
      const paren = indexWhere(toks, k, e, (t) => t.text === "(");
      const params = paren >= 0 ? textOf(paren + 1, closeOf(paren)) : "";
      const body = indexWhere(toks, paren >= 0 ? closeOf(paren) : k, e, (t, m) => t.text === "{" && dep[m] === dep[s]);
      decls.push({ ...base, kind: kindOfFn(path, name, toks, body, body >= 0 ? closeOf(body) : e), name, params, async: isAsync });
      continue;
    }
    if (w(i) === "class") {
      const name = toks[i + 1]?.kind === "word" && !["extends", "implements"].includes(w(i + 1)) ? w(i + 1) : "default";
      const open = indexWhere(toks, i + 1, e, (t, k) => t.text === "{" && dep[k] === dep[s]);
      const head = open >= 0 ? [i + 1, open] : [i + 1, e];
      const extIdx = indexWhere(toks, head[0]!, head[1]!, (t) => t.text === "extends");
      const implIdx = indexWhere(toks, head[0]!, head[1]!, (t) => t.text === "implements");
      const ext = extIdx >= 0 ? textOf(extIdx + 1, implIdx > extIdx ? implIdx : head[1]!) : "";
      const impl = implIdx >= 0 ? commaParts(toks, implIdx + 1, head[1]!).map(([a, b]) => textOf(a, b).replace(/<.*$/, "")) : [];
      const members = open >= 0 ? classMembers(open, closeOf(open)) : [];
      decls.push({ ...base, kind: "クラス", name, members: members.slice(0, MAX_MEMBERS), extends: ext, implements: impl });
      continue;
    }
    if (w(i) === "interface" || w(i) === "type" || w(i) === "enum" || (w(i) === "const" && w(i + 1) === "enum") || w(i) === "namespace" || w(i) === "module") {
      const k = w(i) === "const" ? i + 1 : i;
      const kind = { interface: "interface", type: "型", enum: "列挙型", namespace: "名前空間", module: "名前空間" }[w(k)] ?? "型";
      if (kind === "interface" || kind === "型") typeStmts.push([s, e]);
      decls.push({ ...base, kind, name: w(k + 1) });
      continue;
    }
    if (w(i) === "const" || w(i) === "let" || w(i) === "var") {
      const isConst = w(i) === "const";
      for (const [a, b] of commaParts(toks, i + 1, e)) {
        const eq = indexWhere(toks, a, b, (t, k) => t.text === "=" && dep[k] === dep[a]);
        const nameEnd = eq >= 0 ? eq : b;
        const colon = indexWhere(toks, a, nameEnd, (t, k) => t.text === ":" && dep[k] === dep[a]);
        const name = textOf(a, colon >= 0 ? colon : nameEnd).replace(/;$/, "");
        if (!name) continue;
        let kind = isConst ? "定数" : "変数";
        let extra: Partial<OutlineDecl> = {};
        if (eq >= 0) {
          const fn = arrowOrFunction(eq + 1, b);
          if (fn) {
            kind = kindOfFn(path, name, toks, fn.body, fn.bodyEnd);
            extra = { params: fn.params, async: fn.async };
          }
        }
        decls.push({ ...base, kind, name, ...extra });
      }
      continue;
    }
    if (isDefault) {
      decls.push({ ...base, kind: "export default", name: clip(textOf(i, e).replace(/;$/, ""), 40) });
      continue;
    }
  }

  // export { a, b } で、あとから export したもの
  for (const x of decls) if (exportedNames.has(x.name)) x.exported = true;

  // import()・new URL("./x", import.meta.url)（どこに書いてあっても数える）
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k]!;
    if (t.text === "import" && toks[k + 1]?.text === "(" && toks[k + 2]?.kind === "string" && toks[k - 1]?.text !== ".") {
      imports.push({ spec: unquote(toks[k + 2]!.text), names: [], typeNames: [], typeOnly: false, kind: "dynamic", line: lineOf(t.start), endLine: lineOf(t.end) });
    }
    if (t.text === "new" && toks[k + 1]?.text === "URL" && toks[k + 2]?.text === "(" && toks[k + 3]?.kind === "string" && toks[k + 4]?.text === "," && toks[k + 5]?.text === "import") {
      const spec = unquote(toks[k + 3]!.text);
      if (/^\.{1,2}\//.test(spec) && /\.[cm]?[jt]sx?$/.test(spec)) imports.push({ spec, names: [], typeNames: [], typeOnly: false, kind: "worker", line: lineOf(t.start), endLine: lineOf(t.end) });
    }
  }

  // 型としてしか使っていない名前を見分ける（値として使っている所が 1 つも無ければ、型だけ）
  const used = valueIdents(toks, dep, stmts, importStmts, typeStmts);
  for (const im of imports) {
    if (im.kind !== "import" || im.typeOnly) continue;
    for (const n of im.names) {
      const id = n.startsWith("* as ") ? n.slice(5) : n;
      if (!used.has(id) && !im.typeNames.includes(n)) im.typeNames.push(n);
    }
  }

  // ---- 中心の export と、ファイルの説明 ----
  const base = norm(path.split("/").at(-1)!.replace(/\.(test|spec)?\.?[cm]?[jt]sx?$/, "").replace(/\.[cm]?[jt]sx?$/, ""));
  const exps = decls.filter((x) => x.exported && x.kind !== "export default");
  const values = exps.filter((x) => x.kind !== "型" && x.kind !== "interface");
  // 名前がファイル名と同じもの（値を先に）。code-service.ts の createCodeService のように create を付けたものも
  const same = (x: OutlineDecl) => norm(x.name) === base || norm(x.name) === `create${base}`;
  const main = values.find(same) ?? exps.find(same) ?? (values.length === 1 ? values[0]! : null);
  let head: { text: string; line: number } | null = null;
  const first = stmts[0];
  if (first && toks[first[0]]?.text === "import") {
    const cs = comments.filter((c) => c.end <= toks[first[0]]!.start);
    const s = cleanComment(cs.map((c) => c.text).join("\n"));
    if (s) head = { text: clip(s), line: lineOf(cs[0]!.start) };
  }
  if (!head) {
    const firstCode = stmts.find(([a]) => toks[a]?.text !== "import");
    if (firstCode) {
      const startPos = toks[firstCode[0]]!.start;
      const own = commentBefore(startPos, 0);
      const prevStmt = stmts[stmts.indexOf(firstCode) - 1];
      const after = prevStmt ? toks[prevStmt[1] - 1]!.end : 0;
      const detached = comments.filter((c) => c.start >= after && c.end <= startPos && (!own || lineOf(c.start) < own.line));
      const s = cleanComment(detached.map((c) => c.text).join("\n"));
      if (s) head = { text: clip(s), line: lineOf(detached[0]!.start) };
    }
  }
  const pick = head ? { ...head, of: "file" } : main?.comment ? { text: main.comment, line: main.line, of: main.name } : null;

  return {
    comment: pick?.text ?? "",
    commentLine: pick?.line ?? 0,
    commentOf: pick?.of ?? "",
    main: main ? { kind: main.kind, name: main.name, line: main.line } : null,
    decls: decls.slice(0, MAX_DECLS).map(({ node: _n, ...x }) => x),
    moreDecls: Math.max(0, decls.length - MAX_DECLS),
    imports,
    lines: lineStarts.length,
  };

  /** const f = (…) => … / function (…) { … } / async (…) => … の、引数と中身 */
  function arrowOrFunction(a: number, b: number): { params: string; async: boolean; body: number; bodyEnd: number } | null {
    let k = a;
    let isAsync = false;
    if (toks[k]?.text === "async") {
      isAsync = true;
      k++;
    }
    if (toks[k]?.text === "function") {
      k++;
      if (toks[k]?.text === "*") k++;
      if (toks[k]?.kind === "word" && toks[k + 1]?.text === "(") k++;
      if (toks[k]?.text !== "(") return null;
      const close = closeOf(k);
      return { params: textOf(k + 1, close), async: isAsync, body: close + 1, bodyEnd: b };
    }
    // 型引数 <T>（…）=>
    if (toks[k]?.text === "<") {
      while (k < b && toks[k]?.text !== "(") k++;
    }
    if (toks[k]?.text === "(") {
      const close = closeOf(k);
      let m = close + 1;
      // 戻り値の型（: X）を飛ばして => を探す（深さが同じ所）
      while (m < b && !(toks[m]!.text === "=>" && dep[m] === dep[k])) {
        if (toks[m]!.text === "(" || toks[m]!.text === "{" || toks[m]!.text === "[") m = closeOf(m);
        m++;
        if (m > close + 30) return null;
      }
      if (toks[m]?.text !== "=>") return null;
      return { params: textOf(k + 1, close), async: isAsync, body: m + 1, bodyEnd: b };
    }
    if (toks[k]?.kind === "word" && toks[k + 1]?.text === "=>") return { params: toks[k]!.text, async: isAsync, body: k + 2, bodyEnd: b };
    return null;
  }

  function classMembers(open: number, close: number): OutlineMember[] {
    const out: OutlineMember[] = [];
    let prev = toks[open]!.end;
    for (const [a, b] of split(open + 1, close, dep[open]! + 1)) {
      const c = commentBefore(toks[a]!.start, prev);
      prev = toks[b - 1]!.end;
      let k = a;
      while (toks[k]?.text === "@") {
        k += 2;
        if (toks[k]?.text === "(") k = closeOf(k) + 1;
      }
      let priv = false;
      let isAsync = false;
      let accessor = false;
      while (k < b && (MEMBER_MODS.has(toks[k]!.text) || ((toks[k]!.text === "get" || toks[k]!.text === "set") && toks[k + 1]?.kind === "word")) && toks[k + 1]?.text !== "(" && toks[k + 1]?.text !== "=" && toks[k + 1]?.text !== ":") {
        const m = toks[k]!.text;
        if (m === "private" || m === "protected") priv = true;
        if (m === "async") isAsync = true;
        if (m === "get" || m === "set") accessor = true;
        k++;
      }
      if (toks[k]?.text === "*") k++;
      const nameTok = toks[k];
      if (!nameTok || nameTok.text === ";" || nameTok.text === "}") continue;
      let name = nameTok.text;
      if (name === "[") name = textOf(k, closeOf(k) + 1);
      if (nameTok.kind === "private" || name.startsWith("#")) priv = true;
      if (toks[k + 1]?.text === "?" || toks[k + 1]?.text === "!") k++;
      const line = lineOf(nameTok.start);
      const base = { name, line, comment: c?.text ?? "", ...(priv ? { private: true } : {}) };
      const next = toks[k + 1]?.text;
      if (accessor) out.push({ ...base, kind: "プロパティ" });
      else if (next === "(" || next === "<") {
        const paren = next === "(" ? k + 1 : indexWhere(toks, k + 1, b, (t) => t.text === "(");
        const params = paren >= 0 ? textOf(paren + 1, closeOf(paren)) : "";
        out.push({ ...base, kind: name === "constructor" ? "コンストラクター" : "メソッド", params, ...(isAsync ? { async: true } : {}) });
      } else {
        const eq = indexWhere(toks, k + 1, b, (t, m) => t.text === "=" && dep[m] === dep[a]);
        const fn = eq >= 0 ? arrowOrFunction(eq + 1, b) : null;
        out.push(fn ? { ...base, kind: "メソッド", params: fn.params, ...(fn.async ? { async: true } : {}) } : { ...base, kind: "プロパティ" });
      }
    }
    return out;
  }
}

function indexWhere(toks: Token[], from: number, to: number, f: (t: Token, k: number) => boolean): number {
  for (let k = from; k < to; k++) if (f(toks[k]!, k)) return k;
  return -1;
}

/** a〜b を、深さが同じ所のカンマで分ける */
function commaParts(toks: Token[], a: number, b: number): [number, number][] {
  const out: [number, number][] = [];
  let depth = 0;
  let s = a;
  for (let k = a; k < b; k++) {
    const t = toks[k]!.text;
    if (OPEN.has(t) || (t === "<" && toks[k]!.kind === "punct" && toks[k]!.ctx !== "jsx")) depth++;
    else if (CLOSE.has(t) || (t === ">" && toks[k]!.ctx !== "jsx")) depth = Math.max(0, depth - 1);
    else if (t === "," && depth === 0) {
      if (k > s) out.push([s, k]);
      s = k + 1;
    }
  }
  if (b > s) out.push([s, b]);
  return out;
}

const unquote = (s: string) => s.slice(1, -1);

/** 画面の部品（大文字で始まり、JSX を返す）・フック（use〇〇）・関数 */
function kindOfFn(path: string, name: string, toks: Token[], body: number, bodyEnd: number): string {
  if (/^use[A-Z]/.test(name)) return "フック";
  if (/\.[jt]sx$/i.test(path) && /^[A-Z]/.test(name) && body >= 0) {
    for (let k = body; k < bodyEnd; k++) if (toks[k]!.ctx === "jsx") return "画面の部品";
  }
  return "関数";
}

/**
 * 値として使っている名前（呼ぶ・new する・. で中を使う・JSX のタグにする・値として渡す など）。
 * import の文・interface と type の宣言の中・型の注釈（: X）・implements・as X は数えない。
 * 構文木が無いので、ジェネリクスの中（Map<K, V> の V など）を値と数えることがある
 */
function valueIdents(toks: Token[], dep: number[], stmts: [number, number][], importStmts: Set<number>, typeStmts: [number, number][]): Set<string> {
  const skip = new Set<number>();
  for (const [s, e] of stmts) if (importStmts.has(s)) for (let k = s; k < e; k++) skip.add(k);
  for (const [s, e] of typeStmts) for (let k = s; k < e; k++) skip.add(k);
  const VALUE_PREV = new Set(["new", "=", "return", "(", ",", "[", "...", "=>", "?", "&&", "||", "??", "!", "await", "yield", "throw", "case", "{", "+", "-", "*", "/", "%", "==", "===", "!=", "!==", "<=", ">=", "in", "of", "&", "|", "^", ";", "else", "do", "void", "delete", "export", "default", "+=", "-=", "||=", "&&=", "??="]);
  const used = new Set<string>();
  for (let k = 0; k < toks.length; k++) {
    if (skip.has(k)) continue;
    const t = toks[k]!;
    if (t.kind !== "word") continue;
    const prev = toks[k - 1];
    const next = toks[k + 1];
    if (prev && (prev.text === "." || prev.text === "?.")) continue;
    // JSX のタグ <Foo / </Foo
    if (prev?.ctx === "jsx" && (prev.text === "<" || prev.text === "</")) {
      used.add(t.text);
      continue;
    }
    if (prev && ["as", "satisfies", "implements", "typeof", "keyof", "is", ":"].includes(prev.text) && prev.kind !== "string") {
      // ただし a ? Foo : Bar の Bar と、{ a: Foo }（オブジェクトの値）の Foo は値
      if (prev.text !== ":" || !(ternaryColon(toks, dep, k - 1) || objectColon(toks, dep, k - 1))) continue;
    }
    if (next && ["(", ".", "?.", "[", "`"].includes(next.text) && next.ctx !== "jsx") {
      used.add(t.text);
      continue;
    }
    if (prev && (VALUE_PREV.has(prev.text) || (prev.text === "extends" && classBefore(toks, k)) || prev.text === ":")) used.add(t.text);
    else if (t.nl) used.add(t.text);
  }
  return used;
}

/** k の : が、条件演算子（a ? b : c）の : か */
function ternaryColon(toks: Token[], dep: number[], k: number): boolean {
  for (let m = k - 1; m >= 0 && m > k - 40; m--) {
    if (dep[m]! < dep[k]!) return false;
    if (dep[m] !== dep[k]) continue;
    const x = toks[m]!.text;
    if (x === "?") return true;
    if (x === ";" || x === "," || x === "{" || x === "(") return false;
  }
  return false;
}

/** k の : が、オブジェクトの { a: b } の : か（囲む { の前が = ( , [ return : など、値を書く所） */
function objectColon(toks: Token[], dep: number[], k: number): boolean {
  for (let m = k - 1; m >= 0; m--) {
    if (dep[m]! >= dep[k]!) continue;
    if (toks[m]!.text !== "{" || toks[m]!.ctx === "jsx") return false;
    const before = toks[m - 1]?.text ?? "";
    return ["=", "(", ",", "[", "return", ":", "?", "||", "&&", "??", "{", "..."].includes(before);
  }
  return false;
}

/** k の前に、同じ文の class があるか（class A extends B の B は値） */
function classBefore(toks: Token[], k: number): boolean {
  for (let m = k - 2; m >= 0 && m > k - 8; m--) {
    if (toks[m]!.text === "class") return true;
    if (toks[m]!.text === "interface" || toks[m]!.text === "<" || toks[m]!.text === ",") return false;
  }
  return false;
}
