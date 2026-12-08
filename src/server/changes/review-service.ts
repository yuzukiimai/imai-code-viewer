// PR・MR に付いたコメントを、ホスト（gh・glab）から読む。見るだけで、ホストには書き込まない。
// 読んだものは review.json に残す（ホストにつながらないときにも出せるように）。
// 行への指摘は「書いた時点のコミットの行」に付いている。今のコードと違えば、その行の文字を今のファイルから探して付け直す。
// 見つからなければ「古いコードへの指摘」（outdated）にする。
import { join } from "node:path";
import type { CheckoutInfo, ReviewComments, ReviewThread } from "../../shared/types.ts";
import type { Config } from "../config.ts";
import { locate } from "../anchoring/anchor.ts";
import type { FileSource } from "../files/file-source.ts";
import { git } from "../git/run.ts";
import { detectHost } from "../hosts/detect.ts";
import type { HostThread } from "../hosts/host.ts";
import type { Profile } from "../projects/profile.ts";
import { readJsonFile, writeJsonFile } from "../store/json-file.ts";

export type ReviewServiceDeps = {
  config: Config;
  root: string;
  dataDir: string;
  checkout?: CheckoutInfo;
  files: FileSource;
  profile: () => Profile;
};

type Saved = { fetchedAt: string; threads: HostThread[] };

export function createReviewService(deps: ReviewServiceDeps) {
  const { root, checkout } = deps;
  const file = join(deps.dataDir, "review.json");
  let fetchedThisRun = false;
  let busy: Promise<string | null> | null = null;
  /** "sha:path" → 行の配列（無ければ null） */
  const shown = new Map<string, Promise<string[] | null>>();

  const linesAt = (sha: string, path: string) => {
    const k = `${sha}:${path}`;
    if (!shown.has(k)) shown.set(k, git(root, ["show", k]).then((t) => t.split("\n"), () => null));
    return shown.get(k)!;
  };

  /** ホストから読み直す。失敗したら、その理由を返す */
  async function fetchNow(): Promise<string | null> {
    if (!checkout || checkout.kind !== "request" || !checkout.number) return "PR・MR ではありません";
    const host = await detectHost(root, deps.config, deps.profile().host ?? checkout.host);
    if ("error" in host) return host.error;
    try {
      const threads = await host.comments(checkout.number, { url: checkout.url ?? "", headSha: checkout.headSha });
      writeJsonFile(file, { fetchedAt: new Date().toISOString(), threads } satisfies Saved);
      return null;
    } catch (e) {
      return `コメントを読めませんでした: ${(e as Error).message}`;
    }
  }

  /** 今のコードの行に付け直す */
  async function shape(t: HostThread, head: string): Promise<ReviewThread> {
    const out: ReviewThread = { id: t.id, resolvable: t.resolvable, resolved: t.resolved, notes: t.notes, url: t.url };
    if (!t.path) return out;
    out.path = t.path;
    if (!t.line) return out;
    out.line = t.line;
    out.side = t.side ?? "new";
    const sha = t.lineSha === "base" ? checkout?.baseSha : t.lineSha;
    const want = sha ? (await linesAt(sha, t.path))?.[t.line - 1] : undefined;
    if (want != null) out.snippet = want;
    if (out.side === "old") return out;
    if (!t.outdated && t.lineSha === head) return out;
    // 書いたときの行のコードを、今のファイルで探す。見つかれば、そこに付け直す（ホストが「古い」と言っていても）
    const now = deps.files.read(t.path);
    const hit = want != null && want.trim() && !("error" in now) ? locate(now.text.split("\n"), want, t.line) : null;
    if (hit) {
      if (hit.start !== t.line) out.movedFrom = t.line;
      out.line = hit.start;
    } else out.outdated = true;
    return out;
  }

  return {
    /** refresh: ホストから読み直す。そうでなければ、サーバーを起こしてから 1 回だけ読む */
    async get(refresh: boolean): Promise<ReviewComments> {
      let error: string | null = null;
      if (refresh || !fetchedThisRun) {
        busy ??= fetchNow().finally(() => (busy = null));
        error = await busy;
        fetchedThisRun = true;
      }
      const saved = readJsonFile<Saved | null>(file, null);
      const url = checkout?.url ?? "";
      if (!saved) return { threads: [], fetchedAt: "", url, error: error ?? "まだ読んでいません" };
      const head = (await git(root, ["rev-parse", "HEAD"]).catch(() => "")).trim();
      const threads = await Promise.all(saved.threads.map((t) => shape(t, head)));
      return { threads, fetchedAt: saved.fetchedAt, url, ...(error ? { error } : {}) };
    },
    /** 取り出し直したとき（コミットが変わったとき）に、覚えている中身を捨てる */
    clearCache() {
      shown.clear();
    },
  };
}

export type ReviewService = ReturnType<typeof createReviewService>;
