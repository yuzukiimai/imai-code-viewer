// PR/MR の指摘と、それへの質問の「場所」を決める。画面の部品を使わない、純粋な関数だけを置く。
import type { ReviewThread, Thread } from "../../../shared/types.ts";

/** 指摘への質問の見出し（secLabel）のはじめ */
const LABEL = "レビューの指摘（";

const range = (s: number | undefined, e: number) => (s && s < e ? `${s}-${e}` : `${e}`);

export function reviewPlace(t: ReviewThread): string {
  if (!t.path) return "全体へのコメント";
  if (!t.line) return `${t.path}（ファイル）`;
  return `${t.path}:${range(t.startLine, t.line)}`;
}

/** 一覧で使う短い場所（12 行目・消した行など） */
export function reviewLineLabel(t: ReviewThread): string {
  if (!t.line) return "ファイル全体";
  const n = range(t.startLine, t.line).replace("-", "〜");
  if (t.side === "old") return `消した行（前の ${n} 行目）`;
  return t.outdated ? `古い ${n} 行目` : `${n} 行目`;
}

/** コードの中で指摘を出す行（今のファイルの行）。分からなければ null（ファイルの上に出す） */
export function reviewLines(t: ReviewThread, deleted = false): { start: number; end: number } | null {
  if (!t.line) return null;
  // 消したファイルの表示は、変わる前の中身なので、変わる前の行がそのまま合う
  if (deleted) return t.side === "old" ? { start: t.startLine ?? t.line, end: t.line } : null;
  if (!t.outdated && t.side !== "old") return { start: t.startLine ?? t.line, end: t.line };
  return t.near ? { start: t.near, end: t.near } : null;
}

/** Claude に渡す、指摘の中身（場所・行番号付きのコード・コメント） */
export function reviewText(t: ReviewThread): string {
  const x = t.excerpt;
  const code = x
    ? x.lines.map((l, i) => `${x.start + i >= x.from && x.start + i <= x.to ? ">" : " "} ${x.start + i} | ${l}`).join("\n")
    : t.snippet;
  const state = t.side === "old" ? "変わる前のコードの、消した行への指摘" : t.outdated ? "指摘のあとにコードが変わった。下は指摘したときのコード" : "";
  return [
    `場所: ${reviewPlace(t)}${state ? `（${state}）` : ""}`,
    code ? `指摘した行のコード（> の行）:\n${code}` : "",
    ...t.notes.map((n) => `${n.author}: ${n.body}`),
  ]
    .filter(Boolean)
    .join("\n\n");
}

export const reviewLabel = (t: ReviewThread) => `${LABEL}${reviewPlace(t)}）`;

/** 指摘への質問なら、その場所の文（src/a.ts:3 など） */
export function reviewQuestionPlace(t: Thread): string | null {
  return t.page === "changes" && t.secLabel?.startsWith(LABEL) ? t.secLabel.slice(LABEL.length).replace(/）$/, "") : null;
}

/** 指摘ごとの質問。前に付けた質問（review の無いもの）は、渡した文に入っている最初のコメントで見分ける */
export function questionsByReview(threads: Thread[], reviews: ReviewThread[]): Map<string, Thread[]> {
  const out = new Map<string, Thread[]>();
  for (const t of threads) {
    if (reviewQuestionPlace(t) === null) continue;
    const r = t.review
      ? reviews.find((x) => x.id === t.review)
      : reviews.find((x) => x.path === t.file && !!x.notes[0] && !!t.snippet?.includes(`${x.notes[0].author}: ${x.notes[0].body}`.slice(0, 1000)));
    if (r) out.set(r.id, [...(out.get(r.id) ?? []), t]);
  }
  return out;
}
