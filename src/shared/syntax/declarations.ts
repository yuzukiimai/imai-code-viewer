// JS・TS のファイルの、一番上の宣言（関数・クラス・型・定数など）と、その中身（メソッド・プロパティ・キー）を集める。
// 構文木は作らず、字句（tokenize.ts）の並びとカッコの深さから見分ける。コメントと空白の違いは無視する。
// 「何が変わったか」の一言（symbol-changes.ts）に使う。見分けを外すことはあるが、そのときは「変更」と出るだけにする。
import { tokenize, type Token } from "./tokenize.ts";

export type Member = { kind: string; text: string; start: number };
export type Decl = {
  kind: string;
  /** 関数の引数・戻り値の部分（中身を除いた所） */
  sig?: string;
  /** 宣言全体（字句を空白 1 つでつないだもの） */
  body: string;
  members?: Map<string, Member>;
  /** 名前の位置（文字の位置） */
  start: number;
};
export type Declarations = { decls: Map<string, Decl>; imports: Map<string, string> };

export const isJsLike = (path: string) => /\.(?:[cm]?[jt]sx?)$/i.test(path);

// テンプレート文字列の ${ も開くカッコ（閉じる } と組になる）
const OPEN = new Set(["(", "[", "{", "${"]);
const CLOSE = new Set([")", "]", "}"]);
const STARTERS = new Set(["import", "export", "function", "class", "interface", "type", "enum", "const", "let", "var", "declare", "abstract", "async", "namespace", "module", "@"]);
const MODIFIERS = new Set(["public", "private", "protected", "static", "readonly", "async", "get", "set", "abstract", "override", "declare", "accessor"]);

const join = (ts: Token[]) => ts.map((t) => t.text).join(" ");

/** 字句ごとの深さ（その字句を読む前の深さ）を付ける */
function depths(toks: Token[]): number[] {
  const out: number[] = [];
  let d = 0;
  for (const t of toks) {
    if (t.kind === "punct" && CLOSE.has(t.text)) d = Math.max(0, d - 1);
    out.push(d);
    if (t.kind === "punct" && OPEN.has(t.text)) d++;
  }
  return out;
}

/** i の開きカッコと組になる閉じカッコの番号。無ければ最後 */
function matchClose(toks: Token[], dep: number[], i: number): number {
  for (let k = i + 1; k < toks.length; k++) if (dep[k] === dep[i] && toks[k]!.kind === "punct" && CLOSE.has(toks[k]!.text)) return k;
  return toks.length - 1;
}

/** 一番上の文に分ける */
function statements(toks: Token[], dep: number[]): [number, number][] {
  const out: [number, number][] = [];
  let s = 0;
  for (let k = 1; k < toks.length; k++) {
    if (dep[k] !== 0) continue;
    const prev = toks[k - 1]!;
    const t = toks[k]!;
    const ended = prev.text === ";" || (prev.text === "}" && dep[k - 1] === 0);
    if (prev.text === ";" || (t.nl && (ended || (t.kind === "word" || t.text === "@") && STARTERS.has(t.text)))) {
      if (k > s) out.push([s, k]);
      s = k;
    }
  }
  if (s < toks.length) out.push([s, toks.length]);
  return out;
}

const isName = (t: Token | undefined) => !!t && (t.kind === "word" || t.kind === "string" || t.kind === "number" || t.kind === "private");
const nameText = (t: Token) => (t.kind === "string" ? t.text.slice(1, -1) : t.text);

/**
 * { } の中身（a から b の手前まで）を、メンバーに分ける。
 * 区切り: ; と ,。改行のときも、前が閉じカッコ・名前・文字で、次が名前などなら区切る（; を書かない書き方のため）
 */
function members(toks: Token[], dep: number[], a: number, b: number, kindOf: (item: Token[], name: Token, at: number) => string): Map<string, Member> {
  const out = new Map<string, Member>();
  const base = dep[a] ?? 0;
  let s = a;
  const flush = (e: number) => {
    let item = toks.slice(s, e);
    if (item.at(-1)?.text === ";" || item.at(-1)?.text === ",") item = item.slice(0, -1);
    s = e;
    let i = 0;
    // デコレーター（@Foo(...)）と修飾子を飛ばす
    while (i < item.length) {
      if (item[i]!.text === "@") {
        i += 2;
        if (item[i]?.text === "(") {
          let d = 0;
          for (; i < item.length; i++) {
            if (item[i]!.text === "(") d++;
            else if (item[i]!.text === ")" && --d === 0) break;
          }
          i++;
        }
      } else if (item[i]!.kind === "word" && MODIFIERS.has(item[i]!.text) && isName(item[i + 1]) && item[i + 1]!.text !== "(") i++;
      else if (item[i]!.text === "*") i++;
      else break;
    }
    const name = item[i];
    if (!name || !isName(name) || name.text === "...") return;
    const key = nameText(name);
    if (!out.has(key)) out.set(key, { kind: kindOf(item, name, i), text: join(item), start: name.start });
  };
  for (let k = a; k < b; k++) {
    if (dep[k] !== base) continue;
    const t = toks[k]!;
    const prev = toks[k - 1];
    if (t.text === ";" || t.text === ",") flush(k + 1);
    else if (k > s && t.nl && prev && (CLOSE.has(prev.text) || isName(prev)) && (isName(t) || t.text === "[" || t.text === "@" || t.text === "*")) flush(k);
  }
  if (s < b) flush(b);
  return out;
}

const after = (item: Token[], i: number) => {
  // 名前のあとの ? ! と、型の引数 <...> を飛ばす
  let k = i + 1;
  while (item[k] && (item[k]!.text === "?" || item[k]!.text === "!")) k++;
  if (item[k]?.text === "<") {
    let d = 0;
    for (; k < item.length; k++) {
      if (item[k]!.text === "<") d++;
      else if (item[k]!.text === ">" && --d === 0) break;
    }
    k++;
  }
  return item[k]?.text;
};

const classMember = (item: Token[], name: Token, i: number) => {
  if (name.text === "constructor") return "コンストラクター";
  const mod = item.slice(0, i).map((t) => t.text);
  if (mod.includes("get") || mod.includes("set")) return "ゲッター・セッター";
  return after(item, i) === "(" ? "メソッド" : "プロパティ";
};
const signatureMember = (item: Token[], _n: Token, i: number) => (after(item, i) === "(" ? "メソッド" : "プロパティ");
const objectMember = (item: Token[], _n: Token, i: number) => (after(item, i) === "(" ? "メソッド" : "キー");

export function collectDeclarations(text: string, path: string): Declarations {
  const toks = tokenize(text, { jsx: /\.(?:tsx|jsx|js)$/i.test(path) }).filter((t) => t.kind !== "comment");
  const dep = depths(toks);
  const decls = new Map<string, Decl>();
  const imports = new Map<string, string>();
  const put = (name: string, d: Decl) => {
    if (name && !decls.has(name)) decls.set(name, d);
  };
  /** a 以降の、深さ 0 の最初の text の番号 */
  const find = (a: number, b: number, text: string) => {
    for (let k = a; k < b; k++) if (dep[k] === 0 && toks[k]!.text === text) return k;
    return -1;
  };

  for (const [a, b] of statements(toks, dep)) {
    let i = a;
    const word = (k: number) => (toks[k]?.kind === "word" ? toks[k]!.text : "");
    const body = join(toks.slice(a, b).filter((t, k) => !(k === b - a - 1 && t.text === ";")));

    if (word(i) === "import") {
      const from = toks.slice(a, b).find((t) => t.kind === "string")?.text.slice(1, -1) ?? "";
      const fromAt = toks.slice(a, b).findIndex((t) => t.text === "from");
      if (fromAt < 0) continue; // import "x"（読み込むだけ）
      const clause = toks.slice(a + 1, a + fromAt).filter((t) => t.text !== "type" && t.text !== "typeof");
      for (let k = 0; k < clause.length; k++) {
        const t = clause[k]!;
        if (t.kind !== "word") continue;
        if (clause[k + 1]?.text === "as") continue; // a as b → b を使う
        if (t.text === "as") continue;
        imports.set(t.text, from);
      }
      continue;
    }

    while (["export", "declare", "abstract", "async"].includes(word(i))) i++;
    if (word(i) === "default" && word(i - 1) === "export") {
      const k = i + 1;
      if (!["function", "class", "async"].includes(word(k))) {
        put("export default", { kind: "export default", body, start: toks[i]!.start });
        continue;
      }
      i = k;
      while (word(i) === "async") i++;
    }
    const kw = word(i);
    if (kw === "function") {
      let n = i + 1;
      if (toks[n]?.text === "*") n++;
      const name = toks[n]?.kind === "word" ? toks[n]! : null;
      const open = find(n, b, "{");
      put(name?.text ?? "default", {
        kind: "関数",
        sig: open > 0 ? join(toks.slice(a, open)) : body,
        body,
        start: (name ?? toks[i]!).start,
      });
    } else if (kw === "class" || kw === "interface" || kw === "enum") {
      const name = toks[i + 1]?.kind === "word" && toks[i + 1]!.text !== "extends" && toks[i + 1]!.text !== "implements" ? toks[i + 1]! : null;
      const open = find(i + 1, b, "{");
      const close = open > 0 ? matchClose(toks, dep, open) : -1;
      put(name?.text ?? "default", {
        kind: kw === "class" ? "クラス" : kw === "interface" ? "インターフェース" : "列挙",
        body,
        start: (name ?? toks[i]!).start,
        ...(open > 0 ? { members: members(toks, dep, open + 1, close, kw === "class" ? classMember : kw === "interface" ? signatureMember : () => "値") } : {}),
      });
    } else if (kw === "type" && toks[i + 1]?.kind === "word") {
      const name = toks[i + 1]!;
      const eq = find(i + 2, b, "=");
      const lit = eq > 0 && toks[eq + 1]?.text === "{" ? eq + 1 : -1;
      put(name.text, {
        kind: "型",
        body,
        start: name.start,
        ...(lit > 0 ? { members: members(toks, dep, lit + 1, matchClose(toks, dep, lit), () => "プロパティ") } : {}),
      });
    } else if (kw === "const" || kw === "let" || kw === "var") {
      const name = toks[i + 1];
      if (name?.kind !== "word") continue; // 分割代入（const { a } = …）は見ない
      const kind = kw === "const" ? "定数" : "変数";
      const eq = find(i + 2, b, "=");
      if (eq < 0) {
        put(name.text, { kind, body, start: name.start });
        continue;
      }
      let v = eq + 1;
      if (word(v) === "async") v++;
      const arrow = find(v, b, "=>");
      if (word(v) === "function" || (arrow > 0 && (toks[v]?.text === "(" || toks[v]?.text === "<" || (toks[v]?.kind === "word" && arrow === v + 1)))) {
        // 関数: 中身の始まり（=> の次、または function の { ）より前を、引数・戻り値の部分とする
        const bodyAt = arrow > 0 && word(v) !== "function" ? arrow + 1 : find(v, b, "{");
        put(name.text, { kind: "関数", sig: bodyAt > 0 ? join(toks.slice(a, bodyAt)) : body, body, start: name.start });
      } else if (toks[v]?.text === "{") {
        put(name.text, { kind, body, start: name.start, members: members(toks, dep, v + 1, matchClose(toks, dep, v), objectMember) });
      } else put(name.text, { kind, body, start: name.start });
    }
  }
  return { decls, imports };
}
