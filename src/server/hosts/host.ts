// PR（GitHub）・MR（GitLab）を読む「ホスト」。gh と glab を同じ形で扱う。
// 読むだけで、ホストには書き込まない。
import type { HostKind, ReviewNote, ReviewRequest } from "../../shared/types.ts";
import { run } from "../git/run.ts";

/** 1 つの PR・MR の詳しい中身 */
export type RequestDetail = ReviewRequest & {
  description: string;
  /** ホストが決めている比べる元のコミット（分からなければ null。そのときは merge-base を使う） */
  baseSha: string | null;
  /** ホストが知っている、いちばん新しいコミット */
  headSha: string | null;
};

/**
 * ホストから読んだコメントのスレッド。行は「lineSha のコミットでの行」。
 * 今のコードの行への付け直しは、changes/review-service.ts で行う
 */
export type HostThread = {
  id: string;
  resolvable: boolean;
  resolved: boolean;
  notes: ReviewNote[];
  url: string;
  path?: string;
  /** 変わる前のファイルの名前（分かるときだけ） */
  oldPath?: string;
  line?: number;
  /** 何行かへの指摘なら、はじめの行 */
  startLine?: number;
  side?: "new" | "old";
  /** line がどのコミットの行か。"base" は比べる元（変わる前の行への指摘）。分からなければ無し */
  lineSha?: string;
  /** ホストが「古いコードへの指摘」と言っているもの */
  outdated?: boolean;
};

export type Host = {
  kind: HostKind;
  /** 番号の書き方（#12 か !12） */
  mark: "#" | "!";
  list(state: "open" | "merged"): Promise<ReviewRequest[]>;
  view(n: number): Promise<RequestDetail>;
  /** PR・MR の最新のコミットがある、remote の ref */
  headRef(n: number): string;
  /** 取ってきたコミットを置く、手元の ref */
  localRef(n: number): string;
  /** key（フォルダとデータの名前） */
  keyOf(n: number): string;
  comments(n: number, detail: { url: string; headSha: string | null }): Promise<HostThread[]>;
};

export type HostDeps = { root: string; command: string };

/** gh・glab を動かし、JSON として読む */
export async function runJson(command: string, args: string[], cwd: string): Promise<unknown> {
  const out = await run(command, args, cwd, { timeoutMs: 30_000 });
  const text = out.trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    // --paginate は、ページごとの配列を続けて出すことがある（][ でつながる）
    try {
      return JSON.parse(`[${text.replace(/\]\s*\[/g, ",").replace(/^\[|\]$/g, "")}]`);
    } catch {
      throw new Error(`${command} の返したものを JSON として読めませんでした`);
    }
  }
}

export const SHA_RE = /^[0-9a-f]{40}$/;
export const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
export const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** 長すぎる本文を切る（画面と保存のため） */
export const clip = (s: string, n = 20_000) => (s.length > n ? `${s.slice(0, n)}\n…（長いので切りました）` : s);
