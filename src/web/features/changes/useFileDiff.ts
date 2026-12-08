// 開いているファイルの差分（足した行・消した行）と、そのファイルに付いた PR/MR のコメント。
import { useEffect, useMemo, useState } from "preact/hooks";
import type { FileDiff, ReviewThread } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { highlight } from "../../lib/highlight.ts";
import { markInHtml, type MarkRange } from "../../lib/mark.ts";
import { wordDiff, type CharRange } from "../../lib/word-diff.ts";
import { useWorkspace } from "../workspace/context.ts";

export type FileDiffView = {
  /** 足した・変えた行 */
  added: Set<number>;
  /** 消した行。after の行の後ろに出す。html は色付け済みで、行の中で変わった所に印（wd-del）が付いている */
  removedAfter: Map<number, { text: string; html: string }[]>;
  /** 足した行の中で、変わった所（単語の単位）。印（wd-add）は画面の側で付ける */
  addedWords: Map<number, CharRange[]>;
};

const wordMarks = (rs: CharRange[], cls: string): MarkRange[] => rs.map((r) => ({ ...r, tag: { name: "span", attrs: `class="${cls}"` } }));

/** 行の中の変わった所に印を付ける（足した行の HTML に使う） */
export const markAddedWords = (html: string, rs: CharRange[] | undefined) => (rs?.length ? markInHtml(html, wordMarks(rs, "wd-add")) : html);

/**
 * lines: 今のファイルの行（足した行の中身。消した行と組にして、行の中の差分を出すのに使う）
 */
export function useFileDiff(path: string, enabled: boolean, lines: string[] | null): FileDiffView | null {
  const ws = useWorkspace();
  const changed = ws.changedFiles.get(path);
  const [diff, setDiff] = useState<FileDiff | null>(null);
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
      .catch(() => alive && setDiff(null));
    return () => {
      alive = false;
    };
    // ws.changes が変われば（ファイルが変わった・取り直した）読み直す
  }, [ws.id, path, want, ws.changes]);

  return useMemo(() => {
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
    return { added: new Set(diff.added), removedAfter, addedWords };
  }, [diff, path, lines]);
}

/** そのファイルの、今の行に付いた PR/MR のコメント（行 → スレッド）。古いもの・消した行へのものは左の「変更」タブで見る */
/** このファイルへの指摘。byLine は今の行に付くもの、top はファイルの上に出すもの（ファイル全体・古いコード・変わる前の行への指摘） */
export function useReviewByLine(path: string): { byLine: Map<number, ReviewThread[]>; top: ReviewThread[] } {
  const ws = useWorkspace();
  return useMemo(() => {
    const byLine = new Map<number, ReviewThread[]>();
    const top: ReviewThread[] = [];
    for (const t of ws.review?.threads ?? []) {
      if (t.path !== path) continue;
      if (!t.line || t.outdated || t.side === "old") top.push(t);
      else byLine.set(t.line, [...(byLine.get(t.line) ?? []), t]);
    }
    return { byLine, top };
  }, [ws.review, path]);
}
