// `git status --porcelain=v2 --branch -z` を読む。
import type { GitFile } from "../../shared/types.ts";

export type ParsedStatus = { branch: string | null; head: string | null; upstream: string | null; ahead: number; behind: number; files: GitFile[]; conflicts: string[] };

const STATUS: Record<string, GitFile["status"]> = { A: "added", C: "added", D: "deleted", R: "renamed" };

export function parseStatus(out: string): ParsedStatus {
  const r: ParsedStatus = { branch: null, head: null, upstream: null, ahead: 0, behind: 0, files: [], conflicts: [] };
  const xs = out.split("\0");
  for (let i = 0; i < xs.length; i++) {
    const s = xs[i]!;
    if (s.startsWith("# branch.head ")) r.branch = s.slice(14) === "(detached)" ? null : s.slice(14);
    else if (s.startsWith("# branch.oid ")) r.head = s.slice(13) === "(initial)" ? null : s.slice(13);
    else if (s.startsWith("# branch.upstream ")) r.upstream = s.slice(18);
    else if (s.startsWith("# branch.ab ")) {
      const m = /\+(\d+) -(\d+)/.exec(s);
      if (m) (r.ahead = Number(m[1])), (r.behind = Number(m[2]));
    } else if (s.startsWith("? ")) r.files.push({ path: s.slice(2), status: "added", staged: false, untracked: true });
    else if (s.startsWith("u ")) r.conflicts.push(s.split(" ").slice(10).join(" "));
    else if (s.startsWith("1 ") || s.startsWith("2 ")) {
      const f = s.split(" ");
      const renamed = f[0] === "2";
      const path = f.slice(renamed ? 9 : 8).join(" ");
      const old = renamed ? xs[++i] : undefined;
      const [x, y] = f[1]!;
      // 名前の変更は、起きた側（ステージ済みか、まだか）だけに元の名前を付ける
      if (x !== ".") r.files.push({ path, status: STATUS[x!] ?? "modified", staged: true, ...(x === "R" && old ? { oldPath: old } : {}) });
      if (y !== ".") r.files.push({ path, status: STATUS[y!] ?? "modified", staged: false, ...(y === "R" && old ? { oldPath: old } : {}) });
    }
  }
  return r;
}

/** `git diff` の出力を、かたまりごとに読む */
export function parsePatch(out: string): { binary: boolean; hunks: { oldStart: number; newStart: number; title: string; lines: string[] }[] } {
  const hunks: { oldStart: number; newStart: number; title: string; lines: string[] }[] = [];
  let binary = false;
  let inHunk = false;
  for (const l of out.split("\n")) {
    // ファイルがリンクに変わると、消した分と足した分の 2 つのファイルの差分になる。2 つ目の見出しを、中身にしない
    if (l.startsWith("diff --git ")) inHunk = false;
    const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(l);
    if (m) (inHunk = true), hunks.push({ oldStart: Number(m[1]), newStart: Number(m[2]), title: m[3]!, lines: [] });
    else if (inHunk) {
      if (/^[ +\-\\]/.test(l)) hunks.at(-1)!.lines.push(l);
    } else if (l.startsWith("Binary files ")) binary = true;
  }
  return { binary, hunks };
}
