// 行に付くもの（質問・メモ）を、置く場所ごとにまとめる。
import type { Note, Thread } from "../../../shared/types.ts";

export type LineItems = { threads: Thread[]; notes: Note[] };

/**
 * そのファイルの質問とメモを、keyOf（範囲の最後の行・最初の行 → 置く場所の番号）ごとにまとめる。
 * ファイル全体への質問（行の無いもの）は whole に入れる。
 * コードが変わって付いていた行が見つからないもの（outdated）は、関係の無い行の下に出さず、lost にまとめる
 */
export function groupByPlace(path: string, threads: Thread[], notes: Note[], keyOf: (endLine: number, startLine: number) => number) {
  const byPlace = new Map<number, LineItems>();
  const whole: Thread[] = [];
  const lost: LineItems = { threads: [], notes: [] };
  const slot = (k: number) => {
    let v = byPlace.get(k);
    if (!v) byPlace.set(k, (v = { threads: [], notes: [] }));
    return v;
  };
  for (const t of threads) {
    if (t.path !== path) continue;
    if (!t.startLine) whole.push(t);
    else if (t.anchor?.state === "outdated") lost.threads.push(t);
    else slot(keyOf(t.endLine ?? t.startLine, t.startLine)).threads.push(t);
  }
  for (const n of notes) {
    if (n.path !== path) continue;
    if (n.anchor?.state === "outdated") lost.notes.push(n);
    else slot(keyOf(n.endLine, n.startLine)).notes.push(n);
  }
  return { byPlace, whole, lost };
}
