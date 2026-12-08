// 字句の並び（tokenize.ts）から、カッコの組と役目、型を書いている所かどうか、: や ? の意味を見分ける。
// 構文木を作らずに前後の字句から決めるので、まれに外れる。外れたら、ここの決まりを足す。

import type { Token } from "./tokenize.ts";

export type FrameKind =
  | "params" | "call" | "group" | "cond" | "type-group"
  | "body" | "switch" | "block" | "object" | "destr-obj" | "import-list" | "type-literal" | "class" | "enum"
  | "array" | "index" | "computed" | "destr-arr" | "array-type" | "indexed-access" | "tuple" | "mapped"
  | "generic" | "template" | "jsx-expr";

/** カッコの組 1 つ。open・close は字句（コメントを除いた並び）の番号。閉じが無ければ close は -1 */
export type Frame = {
  kind: FrameKind;
  open: number;
  close: number;
  /** cond・body なら if などのキーワード、call なら呼ぶ関数の名前 */
  detail?: string;
  /** 外側のカッコの番号（一番外なら -1） */
  parent: number;
  /** 中にある、このカッコの直下の , の数 */
  commas: number;
  /** 中身が空なら true */
  empty: boolean;
  // 見分けている途中だけ使う
  ternary: number;
  annot: boolean;
  alias: boolean;
  aliasPending: boolean;
};

/** : ? = ... などを、どの意味で使っているか */
export type Role =
  | "ternary" | "condType" | "optional" | "typeAnnot" | "objColon" | "destrKey" | "switchColon"
  | "defaultParam" | "asExpr" | "asConst" | "importAs" | "typeAlias" | "nonNull" | "not" | "definite"
  | "generic" | "shorthand" | "jsxTag" | "accessor";

export type Analysis = {
  sig: Token[];
  frames: Frame[];
  /** 字句ごとの、すぐ外側のカッコ（-1 なら一番外） */
  frameOf: number[];
  /** 字句ごとの、型を書いている所かどうか */
  inType: boolean[];
  role: (Role | undefined)[];
  /** カッコの字句 → その組（frames の番号） */
  bracketFrame: Map<number, number>;
};

const COND_KW = new Set(["if", "while", "for", "switch", "catch", "with"]);
const BODY_KW = new Set(["else", "try", "finally", "do"]);
const DECL_KW = new Set(["const", "let", "var"]);
/** 名前ではなく、文や式の始まりになる言葉（この後の ( や [ は「呼ぶ」「読む」ではない） */
const NOT_VALUE_WORDS = new Set([
  "return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await",
  "if", "while", "for", "switch", "catch", "with", "const", "let", "var", "export", "import", "default", "extends", "keyof",
]);
const TYPE_FRAMES = new Set<FrameKind>(["type-group", "type-literal", "array-type", "indexed-access", "tuple", "mapped", "generic"]);
const STATEMENT_START = new Set(["export", "const", "let", "var", "type", "interface", "function", "class", "import", "enum", "declare", "abstract", "async"]);

const isWord = (t: Token | undefined, w?: string) => !!t && t.kind === "word" && (w === undefined || t.text === w);
const isP = (t: Token | undefined, ...p: string[]) => !!t && t.kind === "punct" && p.includes(t.text);
/** 値・型の終わりになる字句（この後の ( は「呼ぶ」、{ は「本体」） */
const isValueEnd = (t: Token | undefined) =>
  !!t &&
  ((t.kind === "word" && !NOT_VALUE_WORDS.has(t.text)) ||
    t.kind === "string" || t.kind === "number" || t.kind === "regex" || t.kind === "private" ||
    (t.kind === "punct" && (t.text === ")" || t.text === "]" || t.text === "!" || (t.text === "`" && t.ctx === "template"))));

export function analyze(tokens: Token[]): Analysis {
  const sig = tokens.filter((t) => t.kind !== "comment");
  const frames: Frame[] = [];
  const frameOf: number[] = [];
  const inType: boolean[] = [];
  const role: (Role | undefined)[] = [];
  const bracketFrame = new Map<number, number>();
  const stack: number[] = [];
  // 一番外（ファイル全体）も、注釈などの状態を持たせるために枠として扱う
  const root: Frame = { kind: "block", open: -1, close: -1, parent: -1, commas: 0, empty: false, ternary: 0, annot: false, alias: false, aliasPending: false };
  const top = (): Frame => (stack.length ? frames[stack.at(-1)!]! : root);
  const topIdx = () => (stack.length ? stack.at(-1)! : -1);
  const typeNow = () => {
    const f = top();
    return TYPE_FRAMES.has(f.kind) || f.annot;
  };

  const open = (k: number, kind: FrameKind, detail?: string) => {
    const f: Frame = { kind, open: k, close: -1, detail, parent: topIdx(), commas: 0, empty: true, ternary: 0, annot: false, alias: false, aliasPending: false };
    // 型の中で開いた ( { [ は、中も型（関数の型の引数・型の { } など）
    frames.push(f);
    bracketFrame.set(k, frames.length - 1);
    stack.push(frames.length - 1);
  };

  const opener = (f: Frame) => sig[f.open]!.text;
  const matches = (f: Frame, closeText: string) =>
    closeText === ")" ? opener(f) === "(" : closeText === "]" ? opener(f) === "[" : closeText === "}" ? opener(f) === "{" || opener(f) === "${" : f.kind === "generic";

  /** ( の名前（a.b.c）を後ろから集める */
  const calleeName = (k: number) => {
    const parts: string[] = [];
    let j = k - 1;
    while (j >= 0 && (sig[j]!.kind === "word" || sig[j]!.kind === "private")) {
      parts.unshift(sig[j]!.text);
      if (isP(sig[j - 1], ".", "?.")) {
        parts.unshift(sig[j - 1]!.text);
        j -= 2;
      } else break;
    }
    return parts.join("").slice(-40);
  };

  /** < が型を渡すカッコ（ジェネリクス）か。対になる > までに、型に使う字句だけがあれば true */
  const genericClose = (k: number): number => {
    const prev = sig[k - 1];
    if (!(prev && ((prev.kind === "word" && !NOT_VALUE_WORDS.has(prev.text)) || typeNow() || isP(prev, "=", "(", ",")))) return -1;
    let depth = 0;
    let inner = 0; // 中の ( [ { の深さ。外のカッコを閉じたら、型のカッコではない
    for (let j = k; j < sig.length && j < k + 200; j++) {
      const t = sig[j]!;
      if (t.kind === "punct") {
        if (t.text === "(" || t.text === "[" || t.text === "{") inner++;
        else if (t.text === ")" || t.text === "]" || t.text === "}") {
          if (--inner < 0) return -1;
        }
        if (t.text === "<") depth++;
        else if (t.text === ">") {
          depth--;
          if (depth === 0) {
            if (inner !== 0) return -1;
            const after = sig[j + 1];
            if (!after || isP(after, "(", ")", "=", "{", ">", ",", ";", "[", "]", ".", "|", "&", "=>", "?", ":", "}") || isWord(after, "extends") || isWord(after, "implements")) return j;
            return -1;
          }
        } else if (!["(", ")", "[", "]", "{", "}", ",", ".", "|", "&", ":", ";", "?", "=>", "=", "...", "?."].includes(t.text)) return -1;
      } else if (t.kind !== "word" && t.kind !== "string" && t.kind !== "number" && t.kind !== "template") return -1;
      if (t.nl && depth > 0 && j > k && t.kind === "word" && STATEMENT_START.has(t.text)) return -1;
    }
    return -1;
  };
  const genericCloses = new Set<number>();

  /** { の前を見て、class・interface・enum などの頭か */
  const headerKw = (k: number): string | undefined => {
    for (let j = k - 1; j >= 0 && j > k - 40; j--) {
      const t = sig[j]!;
      if (isP(t, ";", "{", "}", "=", "(", ")", "=>")) return undefined;
      if (t.kind === "word" && ["class", "interface", "enum", "namespace", "module"].includes(t.text) && !isP(sig[j - 1], ".")) return t.text;
    }
    return undefined;
  };

  for (let k = 0; k < sig.length; k++) {
    const t = sig[k]!;
    const prev = sig[k - 1];
    const next = sig[k + 1];
    let f = top();
    if (f.open >= 0 && !isP(t, ")", "]", "}") && !(t.text === ">" && genericCloses.has(k))) f.empty = false;

    // ---- 型の注釈（: 型）の終わり ----
    let annotEndedByBrace = false;
    if (f.annot) {
      if (isP(t, ",", ";", "=", ")", "]", "}", "&&", "||", "??")) f.annot = false;
      else if (isP(t, "{") && isValueEnd(prev) && !isP(prev, "!")) {
        f.annot = false;
        annotEndedByBrace = true;
      } else if (isP(t, "=>")) {
        const pf = prev && isP(prev, ")") ? frames[bracketFrame.get(k - 1) ?? -1] : undefined;
        if (!(pf && pf.kind === "type-group")) f.annot = false;
      } else if (t.nl && f.alias && t.kind === "word" && STATEMENT_START.has(t.text)) f.annot = false;
      if (!f.annot) f.alias = false;
    }

    frameOf[k] = topIdx();
    inType[k] = typeNow();

    if (t.kind === "punct") {
      const p = t.text;
      // ---- 開きカッコ ----
      if (p === "(") {
        if (inType[k]) open(k, "type-group");
        else if (isWord(prev) && COND_KW.has(prev!.text)) open(k, "cond", prev!.text);
        else if (isWord(prev, "function") || (isWord(prev) && isWord(sig[k - 2], "function")) || (isP(prev, "*") && isWord(sig[k - 2], "function"))) open(k, "params");
        else if (isP(prev, ">") && genericCloses.has(k - 1) && isWord(sig[(frames.find((x) => x.close === k - 1)?.open ?? 0) - 2], "function")) open(k, "params");
        else if (isValueEnd(prev) || isP(prev, "?.", ">")) open(k, "call", calleeName(k));
        else open(k, "group");
        continue;
      }
      if (p === "{" && t.ctx === "jsx") {
        open(k, "jsx-expr");
        continue;
      }
      if (p === "${") {
        open(k, "template");
        continue;
      }
      if (p === "{") {
        const hdr = isValueEnd(prev) || isP(prev, ">") ? headerKw(k) : undefined;
        if (inType[k] && !annotEndedByBrace) {
          const mapped = isP(next, "[") && isWord(sig[k + 3], "in") || (isWord(next, "readonly") && isP(sig[k + 2], "["));
          open(k, mapped ? "mapped" : "type-literal");
        } else if (hdr === "class") open(k, "class");
        else if (hdr === "interface") open(k, "type-literal");
        else if (hdr === "enum") open(k, "enum");
        else if (hdr) open(k, "block");
        else if (isP(prev, "=>")) open(k, "body", "arrow");
        else if (isP(prev, ")")) {
          const pf = frames[bracketFrame.get(k - 1) ?? -1];
          if (pf?.kind === "cond") open(k, pf.detail === "switch" ? "switch" : "body", pf.detail);
          else if (pf && (pf.kind === "params" || pf.kind === "call")) {
            pf.kind = "params"; // メソッドの定義（name(a) { … }）
            open(k, "body", "function");
          } else open(k, "block");
        } else if (annotEndedByBrace) open(k, "body", "function");
        else if (isWord(prev) && BODY_KW.has(prev!.text)) open(k, "body", prev!.text);
        else if (isWord(prev) && DECL_KW.has(prev!.text)) open(k, "destr-obj");
        else if ((f.kind === "params" || f.kind === "destr-obj" || f.kind === "destr-arr") && isP(prev, "(", ",", "[")) open(k, "destr-obj");
        else if (isWord(prev, "import") || isWord(prev, "export") || (isWord(prev, "type") && (isWord(sig[k - 2], "import") || isWord(sig[k - 2], "export")))) open(k, "import-list");
        else if (!prev || isP(prev, ";", "{", "}")) open(k, "block");
        else if (prev.kind === "punct" && !isP(prev, ")", "]")) open(k, "object");
        else if (isWord(prev) && NOT_VALUE_WORDS.has(prev.text)) open(k, "object");
        else open(k, "block");
        continue;
      }
      if (p === "[") {
        if (inType[k]) {
          if (isValueEnd(prev) || isP(prev, ">")) open(k, isP(next, "]") ? "array-type" : "indexed-access");
          else if ((f.kind === "type-literal" || f.kind === "mapped") && isWord(sig[k + 2], "in")) open(k, "mapped");
          else open(k, "tuple");
        } else if (isWord(prev) && DECL_KW.has(prev!.text)) open(k, "destr-arr");
        else if ((f.kind === "destr-obj" || f.kind === "destr-arr") && isP(prev, "{", "[", ",", ":")) open(k, "destr-arr");
        else if ((f.kind === "object" || f.kind === "class" || f.kind === "type-literal") && (isP(prev, "{", ",", ";") || t.nl)) open(k, "computed");
        else if (isValueEnd(prev) || isP(prev, "?.")) open(k, "index");
        else open(k, "array");
        continue;
      }
      if (p === "<" && t.ctx !== "jsx") {
        const c = genericClose(k);
        if (c >= 0) {
          genericCloses.add(c);
          role[k] = "generic";
          open(k, "generic");
        }
        continue;
      }
      // ---- 閉じカッコ ----
      if (p === ")" || p === "]" || p === "}" || (p === ">" && genericCloses.has(k))) {
        if (p === ">") role[k] = "generic";
        // 組にならない閉じカッコは、合う開きまで戻る（書きかけのコードでも崩れすぎないように）
        let at = stack.length - 1;
        while (at >= 0 && !matches(frames[stack[at]!]!, p)) at--;
        if (at < 0) continue;
        while (stack.length > at + 1) stack.pop();
        const fi = stack.pop()!;
        const fr = frames[fi]!;
        fr.close = k;
        bracketFrame.set(k, fi);
        frameOf[k] = fr.parent;
        if (p === ")" && (fr.kind === "group" || fr.kind === "call")) {
          // アロー関数の引数: (a, b) => … や (a): T => …
          if (isP(next, "=>")) fr.kind = "params";
          else if (isP(next, ":") && fr.kind === "group" && top().ternary === 0 && !typeNow()) fr.kind = "params";
        }
        continue;
      }
      if (p === ",") {
        if (f.open >= 0) f.commas++;
        continue;
      }
      // ---- : と ? ----
      if (p === "?") {
        if (isP(next, ":", ")", ",") || (isP(next, "=") && f.kind === "params")) role[k] = "optional";
        else {
          role[k] = inType[k] ? "condType" : "ternary";
          f.ternary++;
        }
        continue;
      }
      if (p === ":") {
        if (f.ternary > 0) {
          role[k] = inType[k] ? "condType" : "ternary";
          f.ternary--;
        } else if (f.kind === "object") role[k] = "objColon";
        else if (f.kind === "destr-obj") role[k] = "destrKey";
        else if (f.kind === "type-literal" || f.kind === "mapped") role[k] = "typeAnnot";
        else if (f.kind === "enum" || f.kind === "jsx-expr" || f.kind === "template") role[k] = undefined;
        else if (isCaseColon(k)) role[k] = "switchColon";
        else if ((f.kind === "block" || f.kind === "body") && isWord(prev) && (!sig[k - 2] || isP(sig[k - 2], ";", "{", "}")) && !isWord(next)) {
          role[k] = undefined; // ラベル（outer: for …）
        } else {
          role[k] = "typeAnnot";
          f.annot = true;
        }
        continue;
      }
      if (p === "=") {
        if (f.aliasPending) {
          f.aliasPending = false;
          f.annot = true;
          f.alias = true;
        } else if (f.kind === "params" || f.kind === "destr-obj" || f.kind === "destr-arr" || (f.kind === "group" && isP(sig[f.open + 1], "{", "["))) role[k] = "defaultParam";
        continue;
      }
      if (p === "!") {
        if (isValueEnd(prev) && !isP(prev, "!") && isP(next, ":") && (f.kind === "class" || f.kind === "block" || f.kind === "body")) role[k] = "definite";
        else if (isValueEnd(prev) && (isP(next, ".", ")", ";", ",", "[", "]", "}", "?.", "=", "!") || !next || next.nl)) role[k] = "nonNull";
        else role[k] = "not";
        continue;
      }
      continue;
    }

    if (t.kind === "word") {
      const w = t.text;
      if (isP(prev, ".", "?.")) continue; // プロパティの名前
      if (t.ctx === "jsx" || (isP(prev, "<", "</") && prev!.ctx === "jsx")) {
        role[k] = "jsxTag";
        continue;
      }
      if (w === "type" && (isWord(next) && (isP(sig[k + 2], "=") || isP(sig[k + 2], "<"))) && (!prev || isP(prev, ";", "{", "}") || t.nl || isWord(prev, "export") || isWord(prev, "declare"))) {
        role[k] = "typeAlias";
        f.aliasPending = true;
        continue;
      }
      if (w === "as" && (isValueEnd(prev) || isP(prev, "*", "}") || isWord(prev, "default"))) {
        if (f.kind === "import-list" || isP(prev, "*")) role[k] = "importAs";
        else {
          role[k] = isWord(next, "const") ? "asConst" : "asExpr";
          if (!isWord(next, "const")) f.annot = true;
        }
        continue;
      }
      if (w === "satisfies" && isValueEnd(prev)) {
        f.annot = true;
        continue;
      }
      if ((w === "implements" || w === "extends") && !inType[k] && headerKw(k + 1)) {
        f.annot = true;
        continue;
      }
      if ((w === "get" || w === "set") && isWord(next) && isP(sig[k + 2], "(") && (f.kind === "class" || f.kind === "object")) {
        role[k] = "accessor";
        continue;
      }
      // { a, b } の a（名前と値が同じときの省略）
      if (f.kind === "object" && isP(prev, "{", ",") && isP(next, ",", "}")) role[k] = "shorthand";
    }
  }

  function isCaseColon(k: number): boolean {
    for (let j = k - 1; j >= 0 && j > k - 30; j--) {
      const t = sig[j]!;
      if (isWord(t, "case") || (isWord(t, "default") && j === k - 1)) return true;
      if (isP(t, ";", "{", "}", ":")) return false;
    }
    return false;
  }

  return { sig, frames, frameOf, inType, role, bracketFrame };
}
