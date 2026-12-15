// PDF の中を探す（画面の部品を使わない部分。テストできるように分けた）。
// - ページの文字は、文字のかたまり（pdf.js の text item。文字の層の span 1 つずつ）の並び
// - 探すときは、かたまりをつないだ 1 つの文字の中で探す（行やかたまりをまたいでも当たる）。大文字・小文字は区別しない
// - 色を付けるときは、当たりを、かたまりごとの切れ目に分ける

/** 当たり。ページの文字をつないだものの中の位置（end は含まない） */
export type Hit = { page: number; start: number; end: number };

/** 1 ページの文字のかたまり（strs）の中から q を探す */
export function findInPage(page: number, strs: string[], q: string): Hit[] {
  const needle = q.toLowerCase();
  if (!needle) return [];
  const text = strs.join("").toLowerCase();
  const out: Hit[] = [];
  for (let k = text.indexOf(needle); k >= 0; k = text.indexOf(needle, k + needle.length)) out.push({ page, start: k, end: k + needle.length });
  return out;
}

/** かたまり 1 つの中の切れ目。mark: 当たりの何番目か（当たりでなければ -1） */
export type Piece = { text: string; mark: number };

/**
 * かたまりごとに、当たりの所で切った切れ目を返す（当たりの無いかたまりは null）。
 * 当たりがかたまりをまたぐときは、それぞれのかたまりに、その中の分だけが入る
 */
export function piecesFor(strs: string[], hits: { start: number; end: number }[]): (Piece[] | null)[] {
  let off = 0;
  return strs.map((s) => {
    const a = off;
    const b = off + s.length;
    off = b;
    const parts = hits.map((h, k) => ({ h, k })).filter(({ h }) => h.start < b && h.end > a);
    if (!parts.length) return null;
    const out: Piece[] = [];
    let p = 0;
    for (const { h, k } of parts) {
      const s0 = Math.max(h.start, a) - a;
      const e0 = Math.min(h.end, b) - a;
      if (s0 > p) out.push({ text: s.slice(p, s0), mark: -1 });
      out.push({ text: s.slice(s0, e0), mark: k });
      p = e0;
    }
    if (p < s.length) out.push({ text: s.slice(p), mark: -1 });
    return out;
  });
}
