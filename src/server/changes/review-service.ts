// PR・MR に付いたコメントを、ホスト（gh・glab）から読む。見るだけで、ホストには書き込まない。
// 読んだものは review.json に残す（ホストにつながらないときにも出せるように）。
// 行への指摘は「書いた時点のコミットの行」に付いている。今のコードまでの差分で行のずれを数えて、付け直す。
// 行が変わっていれば「古いコードへの指摘」（outdated）にし、コードの中で出す場所のめやす（near）を付ける。
import { join } from "node:path";
import type { CheckoutInfo, ReviewComments, ReviewThread } from "../../shared/types.ts";
import type { Config } from "../config.ts";
import type { FileSource } from "../files/file-source.ts";
import { isSecretPath } from "../files/secrets.ts";
import { git } from "../git/run.ts";
import { detectHost } from "../hosts/detect.ts";
import type { HostThread } from "../hosts/host.ts";
import type { Profile } from "../projects/profile.ts";
import { readJsonFile, writeJsonFile } from "../store/json-file.ts";
import { mapLine, parseHunks, parseNameStatus, type Hunk } from "./diff-parse.ts";

/** 指摘の行の前後に、何行ずつ出すか。長い範囲への指摘は、終わりの方だけ */
const EXCERPT_AROUND = 3;
const EXCERPT_MAX = 20;

function excerptOf(lines: string[], from: number, to: number): NonNullable<ReviewThread["excerpt"]> {
  const start = Math.max(1, Math.max(from, to - EXCERPT_MAX) - EXCERPT_AROUND);
  return { start, lines: lines.slice(start - 1, to + EXCERPT_AROUND), from, to };
}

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

  /** そのコミットから今の作業フォルダまでの差分。名前の変わったファイルと、ファイルごとのかたまり。1 回の get の間だけ覚える */
  function createDiffs() {
    const renames = new Map<string, Promise<Map<string, string>>>();
    const hunks = new Map<string, Promise<Hunk[] | null>>();
    return {
      /** 元の名前 → 今の名前 */
      renames(sha: string) {
        if (!renames.has(sha))
          renames.set(
            sha,
            git(root, ["diff", "--name-status", "-M", "-z", sha]).then(
              (o) => new Map(parseNameStatus(o).flatMap((f) => (f.oldPath ? [[f.oldPath, f.path] as const] : []))),
              () => new Map(),
            ),
          );
        return renames.get(sha)!;
      },
      hunks(sha: string, from: string, to: string) {
        const k = `${sha}:${from}:${to}`;
        if (!hunks.has(k))
          hunks.set(
            k,
            git(root, ["diff", "-U0", "--no-color", "--no-ext-diff", "-M", sha, "--", ...new Set([from, to])]).then(parseHunks, () => null),
          );
        return hunks.get(k)!;
      },
    };
  }

  /**
   * 今のコードの行に付け直す。書いたときのコミットから今までの差分で、行のずれを数える。
   * （同じ文字の行を探すだけだと、} や return; のような行で、別の所に付いてしまう）
   */
  async function shape(t: HostThread, diffs: ReturnType<typeof createDiffs>): Promise<ReviewThread> {
    const out: ReviewThread = { id: t.id, resolvable: t.resolvable, resolved: t.resolved, notes: t.notes, url: t.url };
    if (!t.path) return out;
    out.path = t.path;
    if (!t.line) return out;
    out.line = t.line;
    if (t.startLine) out.startLine = t.startLine;
    out.side = t.side ?? "new";
    const old = out.side === "old";
    const lost = () => {
      if (!old) out.outdated = true;
      return out;
    };
    const sha = t.lineSha === "base" ? checkout?.baseSha : t.lineSha;
    if (!sha) return lost();

    // 書いたときのコミットでの名前（from）と、今の名前（to）
    const renames = await diffs.renames(sha);
    let from = t.path;
    if (old) from = t.oldPath ?? [...renames].find(([, now]) => now === t.path)?.[0] ?? t.path;
    const to = renames.get(from) ?? from;
    if (isSecretPath(from) || isSecretPath(to)) return lost(); // 秘匿ファイルの中身は出さない
    const src = await linesAt(sha, from);
    const want = src?.[t.line - 1];
    if (!src || want == null) return lost();
    out.snippet = src.slice((t.startLine ?? t.line) - 1, t.line).join("\n");
    out.excerpt = excerptOf(src, t.startLine ?? t.line, t.line);

    const now = deps.files.read(to);
    if ("error" in now) return lost(); // 消えたファイル
    out.path = to;
    const hunks = await diffs.hunks(sha, from, to);
    if (!hunks) return lost();
    const place = (line: number, start?: number) => {
      out.side = "new";
      out.line = line;
      if (start && start < line) out.startLine = start;
      else delete out.startLine;
      if (!old && line !== t.line) out.movedFrom = t.line!;
      // 見出しの行番号と合うよう、今のコードを出す
      out.excerpt = excerptOf(now.text.split("\n"), out.startLine ?? line, line);
      return out;
    };
    const hit = mapLine(hunks, t.line);
    if ("line" in hit) {
      const s = t.startLine ? mapLine(hunks, t.startLine) : null;
      return place(hit.line, s && "line" in s ? s.line : undefined);
    }
    // 行がよそへ動いただけなら、そこに付ける。同じ行が 1 つだけで、文字のある行のときだけ
    if (!old && /[\p{L}\p{N}]{3}/u.test(want)) {
      const same = now.text.split("\n").flatMap((l, i) => (l.trim() === want.trim() ? [i + 1] : []));
      if (same.length === 1) return place(same[0]!);
    }
    out.near = hit.near;
    if (old) out.removed = hit.removed;
    return lost();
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
      const diffs = createDiffs();
      const threads = await Promise.all(saved.threads.map((t) => shape(t, diffs)));
      return { threads, fetchedAt: saved.fetchedAt, url, ...(error ? { error } : {}) };
    },
    /** 取り出し直したとき（コミットが変わったとき）に、覚えている中身を捨てる */
    clearCache() {
      shown.clear();
    },
  };
}

export type ReviewService = ReturnType<typeof createReviewService>;
