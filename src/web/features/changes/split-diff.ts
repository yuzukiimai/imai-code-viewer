// 差分を左右に分けて出すための、行の組み合わせ。左が変わる前、右が今のファイル。
import type { FileDiff } from "../../../shared/types.ts";

/** 消した行。after・index は FileDiffView の removedAfter の中の場所、old は変わる前の行番号 */
export type OldRow = { after: number; index: number; old: number };

export type SplitDiff = {
  /** 今の行 n（1 から）が、変わる前の何行目か。足した行は 0 */
  oldOf: number[];
  /** 今の行の左に並べる、消した行（代わりに入った行と、前から順に組にする） */
  left: Map<number, OldRow>;
  /** 組にならない消した行（右は空ける）。その番号の行の後ろに出す（0 なら先頭） */
  extra: Map<number, OldRow[]>;
};

export function splitDiff(diff: Pick<FileDiff, "added" | "removed">, lineCount: number): SplitDiff {
  const added = new Set(diff.added);
  const left: SplitDiff["left"] = new Map();
  const extra: SplitDiff["extra"] = new Map();
  const byAfter = new Map<number, FileDiff["removed"]>();
  for (const r of diff.removed) byAfter.set(r.after, [...(byAfter.get(r.after) ?? []), r]);

  const oldOf = [0];
  let old = 0;
  for (let n = 0; n <= lineCount; n++) {
    if (n > 0) oldOf[n] = added.has(n) ? 0 : ++old;
    let index = 0;
    for (const r of byAfter.get(n) ?? []) {
      const pairs = Math.min(r.lines.length, r.replacedBy?.count ?? 0);
      const end = r.replacedBy ? r.replacedBy.start + r.replacedBy.count - 1 : n;
      r.lines.forEach((_, i) => {
        const row: OldRow = { after: n, index: index++, old: ++old };
        if (i < pairs) left.set(r.replacedBy!.start + i, row);
        else extra.set(end, [...(extra.get(end) ?? []), row]);
      });
    }
  }
  return { oldOf, left, extra };
}
