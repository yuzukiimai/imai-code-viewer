// 変えた行の、行の中で変わった所（単語の単位）を探す。
// 消した行と足した行の組を、単語・空白・記号の並びに分け、共通の並び（LCS）に入らなかった所を「変わった所」とする。
// 似ていない行どうし（共通の文字が少ない）は、行全体の色で十分なので null を返す。

export type CharRange = { start: number; end: number };
export type WordDiff = { del: CharRange[]; add: CharRange[] };

const TOKEN = /\w+|\s+|[^\w\s]/gu;
/** 表（DP）の大きさの上限。長い行は調べない */
const MAX_CELLS = 40_000;
/** 共通の文字（空白を除く）が、長いほうの行のこの割合より少なければ、似ていないとする */
const MIN_SIMILAR = 0.4;

const tokens = (s: string) => s.match(TOKEN) ?? [];
const solid = (t: string) => t.replace(/\s+/g, "").length;

export function wordDiff(a: string, b: string): WordDiff | null {
  if (a === b) return { del: [], add: [] };
  const x = tokens(a);
  const y = tokens(b);
  if (!x.length || !y.length || x.length * y.length > MAX_CELLS) return null;
  // dp[i][j]: x[i..] と y[j..] の共通の並びの長さ
  const w = y.length + 1;
  const dp = new Uint16Array((x.length + 1) * w);
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      dp[i * w + j] = x[i] === y[j] ? dp[(i + 1) * w + j + 1]! + 1 : Math.max(dp[(i + 1) * w + j]!, dp[i * w + j + 1]!);
  const keepX = new Array<boolean>(x.length).fill(false);
  const keepY = new Array<boolean>(y.length).fill(false);
  let common = 0;
  for (let i = 0, j = 0; i < x.length && j < y.length; ) {
    if (x[i] === y[j]) {
      keepX[i] = keepY[j] = true;
      common += solid(x[i]!);
      i++;
      j++;
    } else if (dp[(i + 1) * w + j]! >= dp[i * w + j + 1]!) i++;
    else j++;
  }
  if (common < Math.max(solid(a), solid(b)) * MIN_SIMILAR) return null;
  return { del: ranges(a, x, keepX), add: ranges(b, y, keepY) };
}

/** 共通でなかった字句を、文字の範囲にする。続いているものはまとめる。空白だけの範囲は出さない */
function ranges(text: string, toks: string[], keep: boolean[]): CharRange[] {
  const out: CharRange[] = [];
  let pos = 0;
  toks.forEach((t, i) => {
    const end = pos + t.length;
    if (!keep[i]) {
      const last = out.at(-1);
      if (last && last.end === pos) last.end = end;
      else out.push({ start: pos, end });
    }
    pos = end;
  });
  return out.filter((r) => solid(text.slice(r.start, r.end)) > 0);
}
