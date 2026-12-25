// 「Git」タブの道: 状態・差分・ステージ・コミット・push・pull。
import { modelOf, type Config } from "../config.ts";
import { runClaudeText } from "../claude/json-job.ts";
import { jobSystemPrompt } from "../claude/prompts.ts";
import { HttpError, readJsonBody } from "../http/respond.ts";
import type { Router } from "../http/router.ts";
import type { Workspace } from "../projects/workspace.ts";

const MAX_PATCH = 24_000;

/** paths（1 個以上）か all: true。どちらも無ければ断る（空の指定を「全部」と取り違えないように） */
function targets(b: { paths?: unknown; all?: unknown }): string[] | null {
  if (b.all === true) return null;
  if (!Array.isArray(b.paths) || !b.paths.length || !b.paths.every((p) => typeof p === "string")) throw new HttpError(400, "ファイルを選んでください");
  return b.paths;
}

export function messagePrompt(patch: string, recent: string[]): string {
  return [
    "次の差分（ステージに入っている変更）の、git のコミットメッセージを 1 つ書いてください。",
    "- 1 行目に、何をどう変えたかを短く。要るときだけ、1 行空けて、理由や補足を数行",
    "- 言葉・書き方は、下の「最近のコミット」に合わせる（無ければ日本語で）",
    "- 答えはメッセージの文だけ。前置き・```・引用符は書かない",
    recent.length ? `\n最近のコミット:\n${recent.map((r) => `- ${r}`).join("\n")}` : "",
    `\n差分${patch.length > MAX_PATCH ? "（長いので途中まで）" : ""}:\n${patch.slice(0, MAX_PATCH)}`,
  ].join("\n");
}

export function registerGitRoutes(r: Router, ws: Workspace, config: Config) {
  const at = (id: string) => ws.get(id).git;
  r.get("/api/projects/:id/git/status", async ({ params }) => ({ git: await at(params.id!).status() }));
  r.get("/api/projects/:id/git/diff", async ({ params, query }) => ({ diff: await at(params.id!).diff(query.get("path") ?? "", query.get("staged") === "1") }));
  r.post("/api/projects/:id/git/stage", async ({ params, req }) => (await at(params.id!).stage(targets(await readJsonBody(req))), { ok: true }));
  r.post("/api/projects/:id/git/unstage", async ({ params, req }) => (await at(params.id!).unstage(targets(await readJsonBody(req))), { ok: true }));
  r.post("/api/projects/:id/git/commit", async ({ params, req }) => at(params.id!).commit(String((await readJsonBody<{ message?: string }>(req)).message ?? "")));
  r.get("/api/projects/:id/git/push-plan", async ({ params }) => ({ plan: await at(params.id!).pushPlan() }));
  r.post("/api/projects/:id/git/push", async ({ params, req }) => {
    const b = await readJsonBody<{ remote?: string; branch?: string; head?: string }>(req);
    await at(params.id!).push({ remote: String(b.remote ?? ""), branch: String(b.branch ?? ""), head: String(b.head ?? "") });
    return { ok: true };
  });
  r.post("/api/projects/:id/git/fetch", async ({ params }) => (await at(params.id!).fetch(), { ok: true }));
  r.post("/api/projects/:id/git/pull", ({ params }) => at(params.id!).pull());
  // メッセージの案（押したときだけ、Claude が作る）
  r.post("/api/projects/:id/git/message", async ({ params, req }) => {
    const b = await readJsonBody<{ model?: string }>(req);
    const p = ws.get(params.id!);
    const { patch, recent } = await p.git.forMessage();
    const text = await runClaudeText(messagePrompt(patch, recent), { config, root: p.info.root, system: jobSystemPrompt(p.profile()), model: modelOf(b.model) });
    return { message: text.trim().replace(/^```\w*\n|\n```$/g, "").trim() };
  });
}
