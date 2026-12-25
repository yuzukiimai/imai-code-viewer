// git diff の出力を読む。git を呼ばない純粋な関数だけを置く（テストしやすいように）。
import type { ChangedFile, CommitInfo, FileDiff } from "../../shared/types.ts";

const STATUS: Record<string, ChangedFile["status"]> = { A: "added", M: "modified", D: "deleted", R: "renamed", C: "added", T: "modified" };

/** git diff --name-status -M -z を読む。名前が変わったもの（R100 など）は、元の名前・新しい名前が続く */
export function parseNameStatus(out: string): { path: string; oldPath?: string; status: ChangedFile["status"] }[] {
  const t = out.split("\0");
  const res: { path: string; oldPath?: string; status: ChangedFile["status"] }[] = [];
  for (let i = 0; i < t.length && t[i]; ) {
    const code = t[i]!;
    const status = STATUS[code[0]!] ?? "modified";
    if (code[0] === "R" || code[0] === "C") {
      res.push({ status, ...(code[0] === "R" ? { oldPath: t[i + 1]! } : {}), path: t[i + 2]! });
      i += 3;
    } else {
      res.push({ status, path: t[i + 1]! });
      i += 2;
    }
  }
  return res;
}

/** git diff --numstat -M -z を読む。名前が変わったものは「数 数 （空）」のあとに、元の名前・新しい名前が続く */
export function parseNumstat(out: string): Map<string, { added: number; removed: number; binary: boolean }> {
  const t = out.split("\0");
  const res = new Map<string, { added: number; removed: number; binary: boolean }>();
  for (let i = 0; i < t.length && t[i]; ) {
    const [a, d, p] = t[i]!.split("\t");
    let path: string;
    if (p === "") {
      path = t[i + 2]!;
      i += 3;
    } else {
      path = p ?? "";
      i += 1;
    }
    res.set(path, { added: a === "-" ? 0 : Number(a), removed: d === "-" ? 0 : Number(d), binary: a === "-" });
  }
  return res;
}

export type Hunk = { oldStart: number; oldCount: number; newStart: number; newCount: number; del: string[]; add: string[] };

/** git diff -U0 の出力から、変わった所（かたまり）を取り出す */
export function parseHunks(text: string): Hunk[] {
  const hunks: Hunk[] = [];
  let h: Hunk | null = null;
  for (const line of text.split("\n")) {
    const m = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (m) {
      h = { oldStart: +m[1]!, oldCount: m[2] == null ? 1 : +m[2], newStart: +m[3]!, newCount: m[4] == null ? 1 : +m[4], del: [], add: [] };
      hunks.push(h);
      continue;
    }
    if (!h) continue;
    // 「\ No newline at end of file」などは飛ばす
    if (line.startsWith("-")) h.del.push(line.slice(1));
    else if (line.startsWith("+")) h.add.push(line.slice(1));
  }
  return hunks;
}

/**
 * 変わる前の行が、変わったあとのどこにあるか。
 * - 残っている行: { line }
 * - 変わった・消えた行: near は出す場所のめやす（代わりに入った行。無ければ直前の行）、removed は差分の消した行の中での場所
 */
export function mapLine(hunks: Hunk[], line: number): { line: number } | { near: number; removed: { after: number; index: number } } {
  let shift = 0;
  for (const h of hunks) {
    // 足しただけのかたまりは、oldStart の行の後ろに入る
    if (h.oldCount ? line < h.oldStart : line <= h.oldStart) break;
    if (h.oldCount && line < h.oldStart + h.oldCount) {
      const index = line - h.oldStart;
      const near = h.newCount ? h.newStart + Math.min(index, h.newCount - 1) : Math.max(1, h.newStart);
      return { near, removed: { after: h.newCount ? h.newStart - 1 : h.newStart, index } };
    }
    shift += h.newCount - h.oldCount;
  }
  return { line: line + shift };
}

/**
 * かたまりを、画面で使う形にする。
 * - 足した行: 変わったあとのファイルの行番号
 * - 消した行: どの行の後ろに出すか。足した行があるかたまりは、その前（newStart - 1）。
 *   足した行が無いかたまりは、git は newStart に「消した所の直前の行」を書くので、その後ろ
 */
export function toFileDiff(path: string, status: ChangedFile["status"], hunks: Hunk[]): FileDiff {
  const added: number[] = [];
  const removed: FileDiff["removed"] = [];
  for (const h of hunks) {
    for (let i = 0; i < h.newCount; i++) added.push(h.newStart + i);
    if (h.del.length)
      removed.push({
        after: h.newCount > 0 ? h.newStart - 1 : h.newStart,
        lines: h.del,
        ...(h.newCount > 0 ? { replacedBy: { start: h.newStart, count: h.newCount } } : {}),
      });
  }
  return { path, status, added, removed };
}

/** git log --format=%H%x1f%an%x1f%aI%x1f%s を読む */
export function parseLog(out: string): CommitInfo[] {
  return out
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      const [sha = "", author = "", date = "", subject = ""] = l.split("\x1f");
      return { sha, author, date, subject };
    });
}
