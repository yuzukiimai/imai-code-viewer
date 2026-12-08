// 文法の解説とカッコの組の入口。画面は、ここの analyzeCode だけを使う。サーバーは syntaxKeys（早見表の「このリポジトリでの使用例」を集める）。
// - JS・TS（.ts .tsx .js .jsx .mjs .cjs など）: 字句解析と文脈で、記号・キーワードの書き方とカッコの役目を見分ける。JSX のタグの組も返す
// - HTML: タグの組（<div と </div>）と、中身を持たないタグの < と >
// - ほかの言語: カッコの組だけ（generic-brackets.ts）
import { analyze, type Analysis } from "./analyze.ts";
import { familyOf, genericPairs } from "./generic-brackets.ts";
import { bracketRole, resolveToken } from "./resolve.ts";
import { tokenize, type Token } from "./tokenize.ts";

/** カッコの組。位置はファイルの先頭からの文字の位置。depth は入れ子の深さ（0 から）。tag は JSX のタグの組（<div と </div>） */
export type BracketPair = { open: number; openLen: number; close: number; closeLen: number; depth: number; role?: string; tag?: boolean };

export type SyntaxInfo = {
  /** 辞書（dictionary.ts）のキー */
  key?: string;
  /** カッコの上なら、その組 */
  pair?: BracketPair;
};

export type CodeSyntax = {
  pairs: BracketPair[];
  explainAt(offset: number): SyntaxInfo | null;
};

const JS_EXT = /\.(ts|mts|cts|tsx|js|mjs|cjs|jsx)$/i;
/** 大きすぎるファイルは調べない（画面が固まらないように） */
const MAX_CHARS = 1_000_000;

export function analyzeCode(text: string, path: string): CodeSyntax | null {
  if (text.length > MAX_CHARS) return null;
  if (JS_EXT.test(path)) return jsSyntax(text, /\.(tsx|jsx|js|mjs|cjs)$/i.test(path));
  const fam = familyOf(path);
  if (!fam) return null;
  const pairs = /\.html?$/i.test(path)
    ? withDepth(htmlTagPairs(text))
    : withDepth(genericPairs(text, fam).map((p) => ({ open: p.open, openLen: 1, close: p.close, closeLen: 1, depth: 0 })));
  const byPos = pairIndex(pairs);
  return { pairs, explainAt: (o) => (byPos.has(o) ? { pair: byPos.get(o)! } : null) };
}

/** JS・TS のファイルの中の、書き方（辞書のキー）と、その位置。コメントと文字列は数えない */
export function syntaxKeys(text: string, path: string): { key: string; start: number }[] {
  if (text.length > MAX_CHARS || !JS_EXT.test(path)) return [];
  const a = analyze(tokenize(text, { jsx: /\.(tsx|jsx|js|mjs|cjs)$/i.test(path) }));
  const out: { key: string; start: number }[] = [];
  for (let k = 0; k < a.sig.length; k++) {
    const key = resolveToken(a, k);
    if (key) out.push({ key, start: a.sig[k]!.start });
  }
  return out;
}

function withDepth(pairs: BracketPair[]): BracketPair[] {
  const sorted = [...pairs].sort((a, b) => a.open - b.open);
  const stack: BracketPair[] = [];
  for (const p of sorted) {
    while (stack.length && stack.at(-1)!.close < p.open) stack.pop();
    p.depth = stack.length;
    stack.push(p);
  }
  return sorted;
}

/** カッコの文字の位置 → 組 */
function pairIndex(pairs: BracketPair[]) {
  const m = new Map<number, BracketPair>();
  for (const p of pairs) {
    for (let i = 0; i < p.openLen; i++) m.set(p.open + i, p);
    for (let i = 0; i < p.closeLen; i++) m.set(p.close + i, p);
  }
  return m;
}

function jsSyntax(text: string, jsx: boolean): CodeSyntax {
  const tokens = tokenize(text, { jsx });
  const a: Analysis = analyze(tokens);
  const sigIndex = new Map<Token, number>(a.sig.map((t, k) => [t, k]));
  const pairs = withDepth(
    a.frames
      .filter((f) => f.close >= 0)
      .map((f) => {
        const o = a.sig[f.open]!;
        const c = a.sig[f.close]!;
        return { open: o.start, openLen: o.end - o.start, close: c.start, closeLen: c.end - c.start, depth: 0, role: bracketRole(f) };
      }),
  );
  // JSX のタグの組は、カッコの深さの色に混ぜない（深さは数えず、あとに足す）
  if (jsx) pairs.push(...jsxTagPairs(tokens));
  const byPos = pairIndex(pairs);

  const tokenAt = (o: number): Token | undefined => {
    let lo = 0;
    let hi = tokens.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const t = tokens[mid]!;
      if (o < t.start) hi = mid - 1;
      else if (o >= t.end) lo = mid + 1;
      else return t;
    }
    return undefined;
  };

  return {
    pairs,
    explainAt(o) {
      const t = tokenAt(o);
      if (!t) return null;
      if (t.kind === "comment") return onCommentMark(text, t, o) ? { key: "comment" } : null;
      if (t.kind === "string") return (o === t.start || o === t.end - 1) && /["']/.test(text[o]!) ? { key: "stringLit" } : null;
      if (t.kind === "template" || t.kind === "jsxText") return null;
      const k = sigIndex.get(t);
      if (k === undefined) return null;
      const key = resolveToken(a, k);
      const pair = byPos.get(o);
      return key || pair ? { key, pair } : null;
    },
  };
}

/** JSX のタグの組。開くタグは「<名前」、閉じるタグは「</名前>」の範囲。<br /> のように自分で閉じるものは組にしない */
export function jsxTagPairs(tokens: Token[]): BracketPair[] {
  const out: BracketPair[] = [];
  const stack: { start: number; end: number; name: string }[] = [];
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k]!;
    if (t.ctx !== "jsx" || t.kind !== "punct") continue;
    const next = tokens[k + 1];
    if (t.text === "<") {
      if (next?.text === ">" && next.ctx === "jsx") stack.push({ start: t.start, end: next.end, name: "" });
      else if (next?.kind === "word") stack.push({ start: t.start, end: next.end, name: next.text });
    } else if (t.text === "/>") stack.pop();
    else if (t.text === "</") {
      const open = stack.pop();
      let end = t.end;
      let j = k + 1;
      if (tokens[j]?.kind === "word") end = tokens[j++]!.end;
      if (tokens[j]?.text === ">" && tokens[j]!.ctx === "jsx") end = tokens[j]!.end;
      if (!open) continue;
      out.push({
        open: open.start,
        openLen: open.end - open.start,
        close: t.start,
        closeLen: end - t.start,
        depth: 0,
        tag: true,
        role: open.name ? `JSX のタグ <${open.name}> の組。開くタグから閉じるタグまでが、このタグの中身` : "フラグメント <> の組。いくつかのタグを、余計なタグを足さずにまとめる",
      });
    }
  }
  return out;
}

/** 中身を持たない HTML のタグ（閉じタグが無い） */
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

/**
 * HTML のタグの組。開くタグは「<名前」、閉じるタグは「</名前>」の範囲（JSX と同じ）。
 * 中身を持たないタグ（<br>・<img …/>）は、< と >（/>）を組にする。コメントと script・style の中身は飛ばす
 */
export function htmlTagPairs(text: string): BracketPair[] {
  const skip: [number, number][] = [];
  for (const m of text.matchAll(/<!--[\s\S]*?-->|(<(script|style)\b[^>]*>)([\s\S]*?)(?=<\/\2\s*>)/gi)) {
    if (m[0].startsWith("<!--")) skip.push([m.index, m.index + m[0].length]);
    else skip.push([m.index + m[1]!.length, m.index + m[0].length]);
  }
  const skipped = (i: number) => skip.some(([s, e]) => i >= s && i < e);
  const out: BracketPair[] = [];
  const stack: { name: string; raw: string; pos: number }[] = [];
  for (const m of text.matchAll(/<(\/?)([A-Za-z][\w-]*)\b[^>]*?(\/?)>/g)) {
    if (skipped(m.index)) continue;
    const raw = m[2]!;
    const name = raw.toLowerCase();
    if (m[1]) {
      const idx = stack.findLastIndex((x) => x.name === name);
      if (idx < 0) continue;
      const [o] = stack.splice(idx);
      out.push({ open: o!.pos, openLen: o!.raw.length + 1, close: m.index, closeLen: m[0].length, depth: 0, tag: true, role: `<${o!.raw}> 要素の始まりと終わり。この 2 つの間が <${o!.raw}> の中身` });
    } else if (m[3] || VOID.has(name)) {
      const cl = m[3] ? 2 : 1;
      out.push({ open: m.index, openLen: 1, close: m.index + m[0].length - cl, closeLen: cl, depth: 0, role: `<${raw}> は中身を持たないタグ。< から ${m[3] ? "/>" : ">"} までで 1 つ（閉じタグは無い）` });
    } else stack.push({ name, raw, pos: m.index });
  }
  return out;
}

/** コメントの印（// /* */ /** と、行の頭の *）の上か。コメントの文の上では説明を出さない */
function onCommentMark(text: string, t: Token, o: number): boolean {
  if (o < t.start + 2) return true;
  if (text.startsWith("*/", t.end - 2) && o >= t.end - 2) return true;
  if (text.startsWith("/**", t.start) && o === t.start + 2) return true;
  const ls = text.lastIndexOf("\n", o - 1) + 1;
  return text[o] === "*" && /^\s*\**$/.test(text.slice(ls, o + 1));
}
