// 2 つの文章の、行の単位の差分（git の差分と同じ形: 同じ行・消した行・足した行）。
// 先頭と最後の同じ行を除いてから、残りを共通の並び（LCS）で比べる。表が大きすぎるときは、残りを全部「消して足した」とする。

export type DiffRow =
  | { kind: "same"; a: number; b: number }
  | { kind: "del"; a: number }
  | { kind: "add"; b: number };

/** 表（DP）の大きさの上限 */
const MAX_CELLS = 4_000_000;

/** 行の番号（a・b）は 0 から数える */
export function lineDiff(a: string[], b: string[]): DiffRow[] {
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let ea = a.length;
  let eb = b.length;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) ea--, eb--;

  const rows: DiffRow[] = [];
  for (let i = 0; i < s; i++) rows.push({ kind: "same", a: i, b: i });
  const n = ea - s;
  const m = eb - s;
  if (n * m > MAX_CELLS) {
    for (let i = s; i < ea; i++) rows.push({ kind: "del", a: i });
    for (let j = s; j < eb; j++) rows.push({ kind: "add", b: j });
  } else {
    // dp[i][j]: a[s+i..ea) と b[s+j..eb) の共通の並びの長さ
    const w = m + 1;
    const dp = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        dp[i * w + j] = a[s + i] === b[s + j] ? dp[(i + 1) * w + j + 1]! + 1 : Math.max(dp[(i + 1) * w + j]!, dp[i * w + j + 1]!);
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[s + i] === b[s + j]) rows.push({ kind: "same", a: s + i++, b: s + j++ });
      // git と同じく、消した行を先に出す
      else if (j >= m || (i < n && dp[(i + 1) * w + j]! >= dp[i * w + j + 1]!)) rows.push({ kind: "del", a: s + i++ });
      else rows.push({ kind: "add", b: s + j++ });
    }
  }
  for (let k = 0; k < a.length - ea; k++) rows.push({ kind: "same", a: ea + k, b: eb + k });
  return rows;
}

/** 消した行と足した行の組（同じ変わり目の中で、前から順に）。行の中の差分を出すのに使う。a の行 → b の行 */
export function pairChanged(rows: DiffRow[]): Map<number, number> {
  const pairs = new Map<number, number>();
  let dels: number[] = [];
  let k = 0;
  for (const r of rows) {
    if (r.kind === "del") {
      if (k) (dels = []), (k = 0);
      dels.push(r.a);
    } else if (r.kind === "add") {
      if (k < dels.length) pairs.set(dels[k]!, r.b);
      k++;
    } else (dels = []), (k = 0);
  }
  return pairs;
}
