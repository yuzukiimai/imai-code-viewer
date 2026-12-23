// 差分: このブランチ・PR/MR で、比べる元から何が変わったか。
// - 取り出した PR/MR・ブランチ: 取り出したときに決めた比べる元（checkout.baseSha）
// - ふつうのフォルダ: 既定のブランチ以外に居るときだけ、既定のブランチと分かれた所（merge-base）
// コミットしていない変更（git で管理しているファイル）も含める。秘匿ファイルは出さない。
import type { ChangedFile, ChangesResult, CheckoutInfo, FileDiff } from "../../shared/types.ts";
import { isSecretPath } from "../files/secrets.ts";
import { baseRefOf, commitExists, currentBranch, mergeBase } from "../git/refs.ts";
import { git } from "../git/run.ts";
import { parseHunks, parseLog, parseNameStatus, parseNumstat, toFileDiff } from "./diff-parse.ts";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { isJsLike } from "../../shared/syntax/declarations.ts";
import { symbolChanges } from "../../shared/syntax/symbol-changes.ts";

export type ChangeServiceDeps = {
  root: string;
  isGit: boolean;
  checkout?: CheckoutInfo;
  /** 比べる元のブランチ（profile.json の map.baseRef）。無ければ既定のブランチ */
  baseRef?: () => string | undefined;
};

/** みんなが使うブランチ。ここに居るときは差分を出さない */
/** 「何が変わったか」を作るファイルの数と、1 つのファイルの項目の数 */
const MAX_SYM_FILES = 200;
const MAX_SYMS = 14;
const SHARED_BRANCHES = new Set(["develop", "main", "master"]);

const CACHE_MS = 2000;
const MAX_OLD_BYTES = 1024 * 1024;

export function createChangeService({ root, isGit, checkout, baseRef }: ChangeServiceDeps) {
  let cache: { at: number; value: Promise<ChangesResult | null> } | null = null;

  /** 比べる元。決められなければ null（差分の機能を出さない） */
  async function base(): Promise<{ sha: string; label: string } | null> {
    if (!isGit) return null;
    if (checkout) {
      if (await commitExists(root, checkout.baseSha)) return { sha: checkout.baseSha, label: checkout.baseLabel };
      return null;
    }
    const branch = await currentBranch(root);
    const ref = await baseRefOf(root, baseRef?.());
    if (!ref) return null;
    // 比べる元のブランチや develop・main・master に居るときは、差分を出さない。
    // ブランチに居ない（detached）ときは出す
    if (branch && (ref === branch || ref === `origin/${branch}` || SHARED_BRANCHES.has(branch))) return null;
    const sha = await mergeBase(root, "HEAD", ref);
    return sha ? { sha, label: `${ref} と分かれた所` } : null;
  }

  async function compute(): Promise<ChangesResult | null> {
    const b = await base();
    if (!b) return null;
    const [names, nums, log, head, status] = await Promise.all([
      git(root, ["diff", "--name-status", "-M", "-z", b.sha]),
      git(root, ["diff", "--numstat", "-M", "-z", b.sha]),
      git(root, ["log", "--format=%H%x1f%an%x1f%aI%x1f%s", "-n", "300", `${b.sha}..HEAD`]),
      git(root, ["rev-parse", "HEAD"]),
      git(root, ["--no-optional-locks", "status", "--porcelain", "--untracked-files=no"]),
    ]);
    const stats = parseNumstat(nums);
    const files: ChangedFile[] = parseNameStatus(names)
      .filter((f) => !isSecretPath(f.path))
      .map((f) => {
        const s = stats.get(f.path) ?? { added: 0, removed: 0, binary: false };
        return { ...f, added: s.added, removed: s.removed, ...(s.binary ? { binary: true } : {}) };
      })
      .sort((a, b) => a.path.localeCompare(b.path));
    return {
      baseSha: b.sha,
      baseLabel: b.label,
      headSha: head.trim(),
      files,
      commits: parseLog(log),
      dirty: status.split("\n").filter(Boolean).length,
      ...(!checkout && isGit ? { branch: (await currentBranch(root)) ?? undefined } : {}),
    };
  }

  function summary(): Promise<ChangesResult | null> {
    if (!cache || Date.now() - cache.at > CACHE_MS) {
      const value = compute();
      cache = { at: Date.now(), value };
      value.catch(() => (cache = null));
    }
    return cache.value;
  }

  let symCache: { key: string; files: Record<string, { items: { change: "add" | "mod" | "del"; text: string }[]; more: number }> } | null = null;

  async function entryOf(path: string): Promise<{ s: ChangesResult; f: ChangedFile } | null> {
    const s = await summary();
    const f = s?.files.find((x) => x.path === path);
    return s && f ? { s, f } : null;
  }

  return {
    summary,
    /** ファイルの中の、変わった行 */
    async fileDiff(path: string): Promise<FileDiff | null> {
      const e = await entryOf(path);
      if (!e) return null;
      if (e.f.binary) return { path, status: e.f.status, added: [], removed: [] };
      const out = await git(root, ["diff", "-U0", "--no-color", "--no-ext-diff", "-M", e.s.baseSha, "--", ...(e.f.oldPath ? [e.f.oldPath, path] : [path])]);
      return toFileDiff(path, e.f.status, parseHunks(out));
    },
    /** 変わる前の中身（消したファイルを見るときに使う） */
    async oldText(path: string): Promise<{ text: string } | { error: string; status: number }> {
      const e = await entryOf(path);
      if (!e || e.f.status === "added") return { error: "変わる前のファイルはありません", status: 404 };
      const out = await git(root, ["cat-file", "-s", `${e.s.baseSha}:${e.f.oldPath ?? path}`]).catch(() => "");
      if (!out || Number(out) > MAX_OLD_BYTES) return { error: "ファイルが大きすぎるか、読めません", status: 413 };
      const text = await git(root, ["show", `${e.s.baseSha}:${e.f.oldPath ?? path}`]);
      if (text.includes("\0")) return { error: "テキストではないファイルです", status: 415 };
      return { text };
    },
    /** 差分の文（git diff の形）。paths を渡すと、そのファイルだけ。Claude に渡すのに使う */
    async patch(paths?: string[], context = 3): Promise<string> {
      const s = await summary();
      if (!s) return "";
      const fs = s.files.filter((f) => !f.binary && (!paths || paths.includes(f.path)));
      if (!fs.length) return "";
      return git(root, ["diff", `-U${context}`, "--no-color", "--no-ext-diff", "-M", s.baseSha, "--", ...fs.flatMap((f) => (f.oldPath ? [f.oldPath, f.path] : [f.path]))]);
    },
    /**
     * ファイルごとの「何が変わったか」の一言（関数・型・定数などの名前の単位。JS・TS だけ）。
     * 1 つのファイルは 14 件まで（残りは more）。差分が変わるまで覚えておく
     */
    async symbols(): Promise<Record<string, { items: { change: "add" | "mod" | "del"; text: string }[]; more: number }>> {
      const s = await summary();
      if (!s) return {};
      const key = `${s.headSha}:${s.baseSha}:${s.files.map((f) => `${f.path}+${f.added}-${f.removed}`).join(",")}`;
      if (symCache?.key === key) return symCache.files;
      const out: Record<string, { items: { change: "add" | "mod" | "del"; text: string }[]; more: number }> = {};
      for (const f of s.files.filter((x) => !x.binary && x.status !== "deleted" && isJsLike(x.path)).slice(0, MAX_SYM_FILES)) {
        try {
          const abs = join(root, f.path);
          if ((await stat(abs)).size > MAX_OLD_BYTES) continue;
          const after = await readFile(abs, "utf8");
          const old = f.status === "added" ? null : await this.oldText(f.path);
          if (old && "error" in old) continue;
          const items = symbolChanges(f.path, old ? old.text : null, after).map(({ change, text }) => ({ change, text }));
          if (items.length) out[f.path] = { items: items.slice(0, MAX_SYMS), more: Math.max(0, items.length - MAX_SYMS) };
        } catch {
          // 読めないファイルは飛ばす
        }
      }
      symCache = { key, files: out };
      return out;
    },
    /** 今のブランチの名前（帯のボタンに出す。ブランチの外なら null） */
    async branch(): Promise<string | null> {
      return isGit ? currentBranch(root) : null;
    },
    /** ファイルが変わったときに、覚えている差分を捨てる */
    invalidate() {
      cache = null;
    },
  };
}

export type ChangeService = ReturnType<typeof createChangeService>;
