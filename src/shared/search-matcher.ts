// 検索語から正規表現を作る。サーバーの全文検索と、画面のファイル内検索の両方で使う（同じ決まりで当てるため）。
import type { SearchQuery } from "./types.ts";

export class MatcherError extends Error {}

/** flags には "g" などを足せる（大文字・小文字の区別は q.caseSensitive で決める） */
export function buildMatcher(q: SearchQuery, flags = ""): RegExp {
  if (!q.q || q.q.length > 500) throw new MatcherError("検索語が空か、長すぎます");
  let src = q.regex ? q.q : q.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (q.wholeWord) src = `\\b(?:${src})\\b`;
  try {
    return new RegExp(src, flags + (q.caseSensitive ? "" : "i"));
  } catch (e) {
    throw new MatcherError(`正規表現が正しくありません: ${(e as Error).message}`);
  }
}

export type TextMatch = { line: number; start: number; end: number };

/** 文の中で当たった所を、行と、その行の中の位置で返す。多すぎるときは limit で止める */
export function findInText(text: string, q: SearchQuery, limit = 10_000): TextMatch[] {
  const re = buildMatcher(q, "g");
  const out: TextMatch[] = [];
  text.split("\n").forEach((line, i) => {
    if (out.length >= limit) return;
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line)) && out.length < limit) {
      if (m[0] === "") {
        re.lastIndex++; // 空の当たり（^ など）で止まらないように
        continue;
      }
      out.push({ line: i + 1, start: m.index, end: m.index + m[0].length });
    }
  });
  return out;
}
