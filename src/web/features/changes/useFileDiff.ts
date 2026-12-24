// 開いているファイルの差分（足した行・消した行）と、そのファイルに付いた PR/MR のコメント。
import { useEffect, useMemo, useState } from "preact/hooks";
import type { FileDiff, ReviewThread } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { highlight } from "../../lib/highlight.ts";
import { markInHtml, type MarkRange } from "../../lib/mark.ts";
import { wordDiff, type CharRange } from "../../lib/word-diff.ts";
import { useWorkspace } from "../workspace/context.ts";
import { reviewLines } from "./review-place.ts";
import { splitDiff, type SplitDiff } from "./split-diff.ts";

export type FileDiffView = {
  /** 足した・変えた行 */
  added: Set<number>;
  /** 消した行。after の行の後ろに出す。html は色付け済みで、行の中で変わった所に印（wd-del）が付いている */
  removedAfter: Map<number, { text: string; html: string }[]>;
  /** 足した行の中で、変わった所（単語の単位）。印（wd-add）は画面の側で付ける */
  addedWords: Map<number, CharRange[]>;
  /** 左右に分けて出すときの、行の組み合わせ */
  split: SplitDiff;
};

const wordMarks = (rs: CharRange[], cls: string): MarkRange[] => rs.map((r) => ({ ...r, tag: { name: "span", attrs: `class="${cls}"` } }));

/** 行の中の変わった所に印を付ける（足した行の HTML に使う） */
export const markAddedWords = (html: string, rs: CharRange[] | undefined) => (rs?.length ? markInHtml(html, wordMarks(rs, "wd-add")) : html);

/**
 * lines: 今のファイルの行（足した行の中身。消した行と組にして、行の中の差分を出すのに使う）
 */
export function useFileDiff(path: string, enabled: boolean, lines: string[] | null): { view: FileDiffView | null; /** まだ読んでいる途中か */ pending: boolean } {
  const ws = useWorkspace();
  const changed = ws.changedFiles.get(path);
  const [diff, setDiff] = useState<FileDiff | null>(null);
  /** 読み終えた（読めなかった）ファイル */
  const [done, setDone] = useState("");
  const want = enabled && !!changed && changed.status !== "deleted" && !changed.binary;

  useEffect(() => {
    if (!want) {
      setDiff(null);
      return;
    }
    let alive = true;
    api
      .fileDiff(ws.id, path)
      .then((d) => alive && setDiff(d))
      .catch(() => alive && setDiff(null))
      .finally(() => alive && setDone(path));
    return () => {
      alive = false;
    };
    // ws.changes が変われば（ファイルが変わった・取り直した）読み直す
  }, [ws.id, path, want, ws.changes]);

  const view = useMemo(() => {
    if (!diff || diff.path !== path) return null;
    const removedAfter = new Map<number, { text: string; html: string }[]>();
    const addedWords = new Map<number, CharRange[]>();
    for (const r of diff.removed) {
      const html = highlight(r.lines.join("\n"), path);
      const rows = r.lines.map((text, i) => {
        // 同じかたまりの i 番目の足した行と組にする（前から順に）
        const n = r.replacedBy && i < r.replacedBy.count ? r.replacedBy.start + i : 0;
        const wd = n && lines ? wordDiff(text, lines[n - 1] ?? "") : null;
        if (wd) addedWords.set(n, wd.add);
        const h = html[i] ?? "";
        return { text, html: wd?.del.length ? markInHtml(h, wordMarks(wd.del, "wd-del")) : h };
      });
      removedAfter.set(r.after, [...(removedAfter.get(r.after) ?? []), ...rows]);
    }
    return { added: new Set(diff.added), removedAfter, addedWords, split: splitDiff(diff, lines?.length ?? 0) };
  }, [diff, path, lines]);
  return { view, pending: enabled && (!ws.changesReady || (want && done !== path)) };
}

const NO_REVIEWS: ReviewThread[] = [];

/**
 * このファイルへの指摘。
 * - byLine: 行の下に出すもの（古い指摘も、だいたいの行が分かればそこに出す）
 * - byRemoved: 差分の消した行（"after:index"）の下に出すもの。差分を出していなければ byLine に入れる
 * - top: ファイルの上に出すもの（ファイル全体への指摘・行が分からない指摘）
 * - marked: 指摘の付いている行（何行かへの指摘なら、その全部）
 */
export function useReviewByLine(path: string, diff: FileDiffView | null = null, deleted = false) {
  const ws = useWorkspace();
  const threads = ws.review?.threads ?? NO_REVIEWS;
  return useMemo(() => {
    const byLine = new Map<number, ReviewThread[]>();
    const byRemoved = new Map<string, ReviewThread[]>();
    const top: ReviewThread[] = [];
    const marked = new Set<number>();
    const push = <K,>(m: Map<K, ReviewThread[]>, k: K, t: ReviewThread) => m.set(k, [...(m.get(k) ?? []), t]);
    for (const t of threads) {
      if (t.path !== path) continue;
      const at = reviewLines(t, deleted);
      const rm = deleted ? undefined : t.removed;
      // 比べる元が指摘のときと違うと、消した行の場所がずれるので、文字も確かめる
      const row = rm && diff?.removedAfter.get(rm.after)?.[rm.index];
      if (rm && row && row.text === t.snippet?.split("\n").at(-1)) push(byRemoved, `${rm.after}:${rm.index}`, t);
      else if (at) {
        push(byLine, at.end, t);
        if (!t.outdated && (deleted || t.side !== "old")) for (let n = at.start; n <= at.end; n++) marked.add(n);
      } else top.push(t);
    }
    return { byLine, byRemoved, top, marked };
  }, [threads, path, diff, deleted]);
}
