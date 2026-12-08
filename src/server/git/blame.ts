// 行の変更履歴（git blame）。その行を最後に変えたコミットの題・本文・書いた人・日付と、ファイルが変わった回数を返す。
import type { BlameInfo } from "../../shared/types.ts";
import { git } from "./run.ts";

export async function blameLine(root: string, path: string, line: number): Promise<BlameInfo> {
  let out: string;
  try {
    out = await git(root, ["blame", "-L", `${line},${line}`, "--porcelain", "--", path]);
  } catch (e) {
    return { error: `変更履歴を読めませんでした: ${(e as Error).message.split("\n")[0]}` };
  }
  const hash = out.split(" ")[0] ?? "";
  if (!hash || /^0+$/.test(hash)) return { uncommitted: true };
  const show = await git(root, ["show", "-s", "--date=short", "--format=%H%x00%an%x00%ad%x00%s%x00%b", hash]);
  const [full = hash, author = "", date = "", subject = "", body = ""] = show.split("\0");
  // このファイルが変わった回数（よく変わる場所かの目安）
  const n = await git(root, ["rev-list", "--count", "HEAD", "--", path]).catch(() => "0");
  return { hash: full.slice(0, 10), author, date, subject, body: body.trim(), fileCommits: Number(n.trim()) || 0 };
}
