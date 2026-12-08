// 変更のまとめ。押したときだけ Claude に作らせ、summary.json に 1 つだけ残す。
// 作ったときの比べる元・先頭のコミットと差分の文のハッシュを覚えておき、変わっていたら「古い」の印を付けて出す
// （コミットしていない変更で差分が変わったときも。作り直すかは人が決める）。
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { ChangeSummary, CheckoutInfo, ServerEvent } from "../../shared/types.ts";
import type { Config } from "../config.ts";
import { runClaudeJson } from "../claude/json-job.ts";
import { jobSystemPrompt } from "../claude/prompts.ts";
import { HttpError } from "../http/respond.ts";
import type { Profile } from "../projects/profile.ts";
import { readJsonFile, writeJsonFile } from "../store/json-file.ts";
import type { ChangeService } from "./change-service.ts";
import { summaryPrompt } from "./change-prompt.ts";

export type SummaryDeps = {
  config: Config;
  root: string;
  dataDir: string;
  checkout?: CheckoutInfo;
  changes: ChangeService;
  profile: () => Profile;
  models: { id: string; label: string }[];
  emit: (e: ServerEvent) => void;
};

const hashOf = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

const strs = (v: unknown, max: number) => (Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean).slice(0, max) : []);

/** Claude の答えを確かめる。読む順番は、変わったファイルだけにする（同じものは 1 回） */
export function cleanSummary(r: unknown, changed: Set<string>): Pick<ChangeSummary, "overview" | "points" | "readingOrder" | "cautions"> {
  const o = (r ?? {}) as Record<string, unknown>;
  const seen = new Set<string>();
  const readingOrder = (Array.isArray(o.readingOrder) ? o.readingOrder : [])
    .map((x) => {
      const e = (x ?? {}) as Record<string, unknown>;
      return { path: String(e.path ?? "").replace(/^\.?\//, ""), why: String(e.why ?? "").trim() };
    })
    .filter((e) => changed.has(e.path) && !seen.has(e.path) && seen.add(e.path));
  const overview = String(o.overview ?? "").trim();
  if (!overview) throw new Error("まとめの答えに overview がありませんでした");
  return { overview, points: strs(o.points, 12), readingOrder, cautions: strs(o.cautions, 8) };
}

export function createSummaryService(deps: SummaryDeps) {
  const file = join(deps.dataDir, "summary.json");
  let cur = readJsonFile<ChangeSummary>(file, { status: "none" });
  if (cur.status === "pending") cur = { ...cur, status: "error", error: "サーバーが止まったため、途中で終わりました" };
  const save = () => {
    writeJsonFile(file, cur);
    deps.emit({ type: "summary-changed" });
  };

  return {
    async get(): Promise<ChangeSummary> {
      if (cur.status !== "done") return cur;
      const c = await deps.changes.summary();
      const stale = !c || c.baseSha !== cur.baseSha || c.headSha !== cur.headSha || (!!cur.patchKey && hashOf(await deps.changes.patch()) !== cur.patchKey);
      return stale ? { ...cur, stale: true } : cur;
    },
    async start(model: string): Promise<ChangeSummary> {
      if (cur.status === "pending") throw new HttpError(409, "いま作っています");
      const c = await deps.changes.summary();
      if (!c) throw new HttpError(400, "比べる元が無いので、まとめる変更がありません");
      if (!c.files.length) throw new HttpError(400, "変わったファイルがありません");
      const patch = await deps.changes.patch();
      const prev = cur;
      cur = {
        status: "pending",
        baseSha: c.baseSha,
        headSha: c.headSha,
        patchKey: hashOf(patch),
        model: deps.models.find((m) => m.id === model)?.label ?? "既定",
        at: new Date().toISOString(),
      };
      save();
      const changed = new Set(c.files.map((f) => f.path));
      runClaudeJson(summaryPrompt(c, deps.checkout, patch), { config: deps.config, root: deps.root, system: jobSystemPrompt(deps.profile()), model })
        .then((r) => {
          cur = { ...cur, status: "done", ...cleanSummary(r, changed) };
        })
        .catch((e: Error) => {
          // 失敗しても、前に作ったまとめは残す（エラーだけを見せる）
          cur = prev.status === "done" ? { ...prev, error: `作り直せませんでした: ${e.message}` } : { ...cur, status: "error", error: e.message };
        })
        .finally(save);
      return cur;
    },
  };
}

export type SummaryService = ReturnType<typeof createSummaryService>;
