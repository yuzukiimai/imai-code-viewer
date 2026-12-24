// 差分で、変わっていない所をたたむ計算（GitHub の差分と同じ。部品から切り離してある）。行は 1 から数える。

export type Span = { start: number; end: number };

/** 変わった所の前後に、たたまずに残す行の数 */
export const FOLD_CONTEXT = 3;
/** これより短い所は、たたんでも帯と同じ高さなので、そのまま出す */
const MIN_FOLD = 2;

/** たたむ範囲。keep はたたまない範囲（重なっていても、total からはみ出していてもよい） */
export function foldSpans(total: number, keep: Iterable<Span>): Span[] {
  const shown = new Uint8Array(total + 2);
  for (const k of keep) if (k.end >= 1 && k.start <= total) shown.fill(1, Math.max(1, k.start), Math.min(total, k.end) + 1);
  const out: Span[] = [];
  for (let n = 1; n <= total; n++) {
    if (shown[n]) continue;
    const start = n;
    while (n < total && !shown[n + 1]) n++;
    if (n - start + 1 >= MIN_FOLD) out.push({ start, end: n });
  }
  return out;
}

/** その行と、前後の数行 */
export const around = (start: number, end = start): Span => ({ start: start - FOLD_CONTEXT, end: end + FOLD_CONTEXT });

/** たたんだ所のすぐ後が、どの関数などの中か。git と同じく、字下げの無い、文字で始まる行を上へ探す */
export function headingAbove(lineAt: (n: number) => string | undefined, from: number): string {
  for (let n = from; n >= 1; n--) {
    const s = lineAt(n);
    if (s && /^[\p{L}_$]/u.test(s)) return s.slice(0, 120);
  }
  return "";
}
