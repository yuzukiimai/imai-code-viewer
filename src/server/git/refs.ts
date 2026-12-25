// git の ref（ブランチ・コミット）を調べる小さな道具。
import { git } from "./run.ts";

/** そのコミットが手元にあるか */
export async function commitExists(root: string, ref: string): Promise<boolean> {
  try {
    await git(root, ["rev-parse", "--verify", "-q", `${ref}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

export async function revParse(root: string, ref: string): Promise<string> {
  return (await git(root, ["rev-parse", "--verify", "-q", `${ref}^{commit}`])).trim();
}

export async function mergeBase(root: string, a: string, b: string): Promise<string | null> {
  try {
    return (await git(root, ["merge-base", a, b])).trim() || null;
  } catch {
    return null;
  }
}

/** 今のブランチ。ブランチに居ない（detached）なら null */
export async function currentBranch(root: string): Promise<string | null> {
  try {
    // --short は使わない（同じ名前のタグがあると heads/〇〇 になる）
    const b = (await git(root, ["symbolic-ref", "-q", "HEAD"])).trim();
    return b.replace(/^refs\/heads\//, "") || null;
  } catch {
    return null;
  }
}

/**
 * 既定のブランチ（比べる元）。origin の HEAD が指すもの。無ければ develop・main・master の順に探す。
 * 返すのは ref の名前（origin/main など）
 */
export async function defaultBaseRef(root: string): Promise<string | null> {
  try {
    const head = (await git(root, ["symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"])).trim();
    if (head && (await commitExists(root, head))) return head;
  } catch {
    // origin/HEAD が無い（clone でなく init したフォルダなど）
  }
  for (const name of ["develop", "main", "master"]) {
    for (const ref of [`origin/${name}`, name]) if (await commitExists(root, ref)) return ref;
  }
  return null;
}

/** 比べる元: profile.json の map.baseRef（あれば）か、既定のブランチ */
export async function baseRefOf(root: string, preferred: string | undefined): Promise<string | null> {
  if (preferred && isSafeRefName(preferred) && (await commitExists(root, preferred))) return preferred;
  return defaultBaseRef(root);
}

/** ブランチ名として使ってよい文字だけか（オプションに見えるもの・.. を含むものは断る） */
export const isSafeRefName = (name: string) => /^[\w./-]{1,200}$/.test(name) && !name.startsWith("-") && !name.includes("..") && !name.endsWith(".lock");
