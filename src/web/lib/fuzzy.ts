// ファイル名のあいまい検索（左のツリーの検索欄。⌘P）。打った文字が、順番どおりにパスの中にあれば当たりにする。空白で区切ると、言葉ごとに順不同で当てる。
// 点数: ファイル名の部分で当たる・続けて当たる・単語の頭で当たるほど高い。短いパスを少し優先する。

export type FuzzyHit = { path: string; score: number; /** 当たった文字の位置（色を付ける） */ positions: number[] };

const isWordStart = (s: string, i: number) => i === 0 || /[/_.\-\s]/.test(s[i - 1]!) || (/[a-z]/.test(s[i - 1]!) && /[A-Z]/.test(s[i]!));

/** 1 つの言葉を、順番どおりにパスの中で探す（後ろから合わせ、ファイル名の側で当たるほうを選ぶ） */
function matchTerm(q: string, path: string, lower: string, nameStart: number): { score: number; positions: number[] } | null {
  const positions: number[] = [];
  let j = lower.length - 1;
  for (let i = q.length - 1; i >= 0; i--) {
    while (j >= 0 && lower[j] !== q[i]) j--;
    if (j < 0) return null;
    positions.unshift(j);
    j--;
  }
  let score = 0;
  positions.forEach((p, k) => {
    score += 1;
    if (p >= nameStart) score += 2;
    if (k > 0 && positions[k - 1] === p - 1) score += 3;
    if (isWordStart(path, p)) score += 2;
  });
  return { score, positions };
}

/** 空白で区切った言葉は、1 つずつ・順不同で当てる（「handler glossary」で glossary/handler.ts に当たる） */
export function fuzzyMatch(query: string, path: string): FuzzyHit | null {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return { path, score: 0, positions: [] };
  const lower = path.toLowerCase();
  const nameStart = path.lastIndexOf("/") + 1;
  let score = 0;
  const pos = new Set<number>();
  for (const t of terms) {
    const m = matchTerm(t, path, lower, nameStart);
    if (!m) return null;
    score += m.score;
    m.positions.forEach((p) => pos.add(p));
  }
  score -= path.length / 100;
  return { path, score, positions: [...pos].sort((a, b) => a - b) };
}

export function fuzzySearch(query: string, paths: string[], limit = 50): FuzzyHit[] {
  const hits: FuzzyHit[] = [];
  for (const p of paths) {
    const h = fuzzyMatch(query, p);
    if (h) hits.push(h);
  }
  return hits.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path)).slice(0, limit);
}
