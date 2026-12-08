// JavaScript・TypeScript の字句解析（コードを、名前・記号・文字列などの「字句」に分ける）。
// 構文木は作らない。文法の解説（resolve.ts）とカッコの組（brackets.ts）が、字句の並びから見分ける。
// - 文字列・コメント・正規表現・テンプレート文字列の中のカッコや記号を、コードとして数えない
// - JSX（.tsx・.jsx・.js）の <div> などのタグと、タグの間の文字を見分ける
// TypeScript 7 には JS から使える安定した構文解析が無いため、自前で書いた（docs/progress.md）。

export type TokKind = "word" | "punct" | "string" | "number" | "regex" | "comment" | "template" | "jsxText" | "private";

export type Token = {
  kind: TokKind;
  text: string;
  start: number;
  end: number;
  /** テンプレート文字列の ` ${ } と、JSX のタグ・{ } の印 */
  ctx?: "template" | "jsx";
  /** この字句の前に改行があれば true（文の切れ目を見るため） */
  nl?: boolean;
};

// 長いものから先に合わせる。> は 1 文字ずつにする（Array<Array<T>> の >> を 1 つにしないため）
const PUNCT = [
  "...", "===", "!==", "**=", "<<=", "&&=", "||=", "??=",
  "=>", "==", "!=", "<=", ">=", "&&", "||", "??", "?.", "++", "--", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "**", "<<",
  "{", "}", "(", ")", "[", "]", ";", ",", "<", ">", "+", "-", "*", "/", "%", "&", "|", "^", "!", "~", "?", ":", "=", ".", "@", "#",
];

/** この字句のあとに / が来たら、割り算ではなく正規表現の始まり */
const REGEX_AFTER_WORDS = new Set(["return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await"]);
/** この字句のあとに < が来たら、JSX のタグの始まり（.tsx など） */
const EXPR_START_WORDS = new Set(["return", "yield", "default", "await", "case", "else", "do"]);

const ID_START = /[\p{ID_Start}$_]/u;
const ID_PART = /[\p{ID_Continue}$‌‍]/u;

export function tokenize(text: string, opts: { jsx?: boolean } = {}): Token[] {
  const out: Token[] = [];
  let i = 0;
  let nl = false;

  const push = (kind: TokKind, start: number, end: number, ctx?: Token["ctx"]) => {
    const t: Token = { kind, text: text.slice(start, end), start, end };
    if (ctx) t.ctx = ctx;
    if (nl) t.nl = true;
    nl = false;
    out.push(t);
  };
  /** 最後のコメントでない字句 */
  const lastSig = () => {
    for (let k = out.length - 1; k >= 0; k--) if (out[k]!.kind !== "comment") return out[k];
    return undefined;
  };
  const regexAllowed = () => {
    const p = lastSig();
    if (!p) return true;
    if (p.kind === "word") return REGEX_AFTER_WORDS.has(p.text);
    if (p.kind === "punct") return !(p.text === ")" || p.text === "]" || p.text === "}");
    return false;
  };
  const jsxAllowed = () => {
    if (!opts.jsx) return false;
    const p = lastSig();
    if (!p) return true;
    if (p.kind === "word") return EXPR_START_WORDS.has(p.text);
    // a?.<T>(…) の < は型引数（JSX ではない）
    if (p.kind === "punct") return !(p.text === ")" || p.text === "]" || (p.text === "}" && p.ctx !== "jsx") || p.text === "++" || p.text === "--" || p.text === "?.");
    return p.kind === "jsxText";
  };

  const skipSpace = () => {
    while (i < text.length) {
      const c = text[i]!;
      if (c === "\n") nl = true;
      if (c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f" || c === "\v" || c === " " || c === "﻿") i++;
      else break;
    }
  };

  const scanString = (q: string) => {
    const s = i++;
    while (i < text.length && text[i] !== q && text[i] !== "\n") i += text[i] === "\\" ? 2 : 1;
    if (text[i] === q) i++;
    push("string", s, Math.min(i, text.length));
  };

  const scanRegex = () => {
    const s = i++;
    let inClass = false;
    while (i < text.length && text[i] !== "\n") {
      const c = text[i]!;
      if (c === "\\") i += 2;
      else {
        if (c === "[") inClass = true;
        else if (c === "]") inClass = false;
        else if (c === "/" && !inClass) break;
        i++;
      }
    }
    if (text[i] === "/") i++;
    while (i < text.length && /[a-z]/i.test(text[i]!)) i++;
    push("regex", s, i);
  };

  const scanNumber = () => {
    const m = /^(?:0[xXbBoO][\da-fA-F_]+n?|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?n?)/.exec(text.slice(i, i + 64));
    const s = i;
    i += m ? m[0].length : 1;
    push("number", s, i);
  };

  const scanWord = (kind: TokKind = "word", extra = "") => {
    const s = i;
    i++;
    while (i < text.length && (ID_PART.test(text[i]!) || extra.includes(text[i]!))) i++;
    push(kind, s, i);
  };

  /** テンプレート文字列。` と ${ と } を印付きの記号に、間の文字を template にする */
  const scanTemplate = () => {
    push("punct", i, i + 1, "template");
    i++;
    let s = i;
    while (i < text.length) {
      const c = text[i]!;
      if (c === "\\") {
        i += 2;
      } else if (c === "`") {
        if (i > s) push("template", s, i);
        push("punct", i, i + 1, "template");
        i++;
        return;
      } else if (c === "$" && text[i + 1] === "{") {
        if (i > s) push("template", s, i);
        push("punct", i, i + 2, "template");
        i += 2;
        scanCode("}");
        if (text[i] === "}") {
          push("punct", i, i + 1, "template");
          i++;
        }
        s = i;
      } else i++;
    }
    if (i > s) push("template", s, i);
  };

  /** JSX の { } の中の式 */
  const scanJsxExpr = () => {
    push("punct", i, i + 1, "jsx");
    i++;
    scanCode("}");
    if (text[i] === "}") {
      push("punct", i, i + 1, "jsx");
      i++;
    }
  };

  /** JSX のタグ 1 つ（中身と閉じタグまで）。< の上で呼ぶ */
  const scanJsxElement = () => {
    push("punct", i, i + 1, "jsx"); // <
    i++;
    skipSpace();
    if (text[i] === ">") {
      // <> フラグメント
      push("punct", i, i + 1, "jsx");
      i++;
      scanJsxChildren();
      return;
    }
    if (i < text.length && ID_START.test(text[i]!)) scanWord("word", ".:-");
    // 属性
    for (;;) {
      skipSpace();
      if (i >= text.length) return;
      const c = text[i]!;
      if (c === "/" && text[i + 1] === ">") {
        push("punct", i, i + 2, "jsx");
        i += 2;
        return;
      }
      if (c === ">") {
        push("punct", i, i + 1, "jsx");
        i++;
        scanJsxChildren();
        return;
      }
      if (c === "{") scanJsxExpr();
      else if (c === '"' || c === "'") scanString(c);
      else if (c === "=") {
        push("punct", i, i + 1);
        i++;
      } else if (ID_START.test(c)) scanWord("word", "-:");
      else if (c === "/" && text[i + 1] === "/") skipComment();
      else if (c === "/" && text[i + 1] === "*") skipComment();
      else i++; // 読めない文字は飛ばす
    }
  };

  /** JSX のタグの間（文字・{式}・子のタグ）と、閉じタグ */
  const scanJsxChildren = () => {
    let s = i;
    const flush = () => {
      if (i > s && text.slice(s, i).trim()) push("jsxText", s, i);
    };
    while (i < text.length) {
      const c = text[i]!;
      if (c === "{") {
        flush();
        scanJsxExpr();
        s = i;
      } else if (c === "<" && text[i + 1] === "/") {
        flush();
        push("punct", i, i + 2, "jsx"); // </
        i += 2;
        skipSpace();
        if (i < text.length && ID_START.test(text[i]!)) scanWord("word", ".:-");
        skipSpace();
        if (text[i] === ">") {
          push("punct", i, i + 1, "jsx");
          i++;
        }
        return;
      } else if (c === "<") {
        flush();
        scanJsxElement();
        s = i;
      } else i++;
    }
    flush();
  };

  const skipComment = () => {
    const s = i;
    if (text[i + 1] === "/") {
      const e = text.indexOf("\n", i);
      i = e < 0 ? text.length : e;
    } else {
      const e = text.indexOf("*/", i + 2);
      i = e < 0 ? text.length : e + 2;
    }
    const keepNl = nl;
    push("comment", s, i);
    nl = keepNl || text.slice(s, i).includes("\n");
  };

  /** ふつうのコード。until の閉じカッコ（入れ子の外のもの）の手前で止まる */
  function scanCode(until?: "}") {
    let depth = 0;
    while (i < text.length) {
      skipSpace();
      if (i >= text.length) return;
      const c = text[i]!;
      const c2 = text[i + 1];
      if (c === "/" && (c2 === "/" || c2 === "*")) {
        skipComment();
        continue;
      }
      if (c === '"' || c === "'") {
        scanString(c);
        continue;
      }
      if (c === "`") {
        scanTemplate();
        continue;
      }
      if (/\d/.test(c) || (c === "." && c2 !== undefined && /\d/.test(c2))) {
        scanNumber();
        continue;
      }
      if (ID_START.test(c) || c === "\\") {
        scanWord();
        continue;
      }
      if (c === "#" && c2 !== undefined && ID_START.test(c2)) {
        scanWord("private");
        continue;
      }
      if (c === "/" && regexAllowed()) {
        scanRegex();
        continue;
      }
      if (c === "<" && jsxAllowed() && c2 !== undefined && (ID_START.test(c2) || c2 === ">")) {
        scanJsxElement();
        continue;
      }
      if (c === "}" && until && depth === 0) return;
      const p = PUNCT.find((x) => text.startsWith(x, i) && !(x === "?." && /\d/.test(text[i + 2] ?? "")));
      const len = p?.length ?? 1;
      if (c === "{") depth++;
      else if (c === "}") depth--;
      push("punct", i, i + len);
      i += len;
    }
  }

  scanCode();
  return out;
}
