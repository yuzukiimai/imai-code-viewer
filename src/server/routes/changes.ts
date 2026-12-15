// ブランチ・PR/MR の道: 一覧、取り出す・取り直す・片付ける、差分、PR/MR のコメント。
import type { OpenCheckoutBody } from "../../shared/types.ts";
import { modelOf } from "../config.ts";
import type { CheckoutService } from "../checkouts/checkout-service.ts";
import { HttpError, readJsonBody } from "../http/respond.ts";
import type { Router } from "../http/router.ts";
import type { Workspace } from "../projects/workspace.ts";

export function registerChangeRoutes(r: Router, ws: Workspace, checkouts: CheckoutService) {
  // ---- ブランチ・PR/MR の一覧と取り出し ----
  r.get("/api/projects/:id/refs", ({ params }) => checkouts.refs(params.id!));
  r.post("/api/projects/:id/refs/fetch", ({ params }) => checkouts.fetchAll(params.id!));
  r.post("/api/projects/:id/checkouts", async ({ params, req }) => {
    const body = await readJsonBody<Partial<OpenCheckoutBody>>(req);
    return { project: await checkouts.open(params.id!, body) };
  });
  // 取り出したもの（子のプロジェクト）を、最新に取り直す・片付ける
  r.post("/api/projects/:id/checkout/refresh", ({ params }) => checkouts.refresh(params.id!));
  // フォルダのデータを全部消す（消す前に、消えるものを数えて見せる）
  // 一覧に無いフォルダ（「外す」で外したもの）のデータ
  r.get("/api/orphan-data", () => ({ orphans: checkouts.orphans() }));
  r.delete("/api/orphan-data/:id", ({ params }) => checkouts.purgeOrphan(params.id!));
  r.get("/api/projects/:id/data", ({ params }) => checkouts.dataSummary(params.id!));
  r.delete("/api/projects/:id/data", ({ params }) => checkouts.purgeProject(params.id!));
  r.delete("/api/projects/:id/checkout", ({ params, query }) => checkouts.remove(params.id!, query.get("purge") === "1"));

  // ---- 差分 ----
  r.get("/api/projects/:id/changes", async ({ params }) => ({ changes: await ws.get(params.id!).changes.summary() }));
  r.get("/api/projects/:id/changes/file", async ({ params, query }) => {
    const diff = await ws.get(params.id!).changes.fileDiff(query.get("path") ?? "");
    if (!diff) throw new HttpError(404, "変わったファイルではありません");
    return { diff };
  });
  r.get("/api/projects/:id/branch", async ({ params }) => ({ branch: await ws.get(params.id!).changes.branch() }));
  r.get("/api/projects/:id/changes/symbols", async ({ params }) => ({ files: await ws.get(params.id!).changes.symbols() }));
  r.get("/api/projects/:id/changes/old", async ({ params, query }) => {
    const path = query.get("path") ?? "";
    const res = await ws.get(params.id!).changes.oldText(path);
    if ("error" in res) throw new HttpError(res.status, res.error);
    return { path, text: res.text };
  });

  // ---- 変更のまとめ（Claude が作る） ----
  r.get("/api/projects/:id/changes/summary", async ({ params }) => ({ summary: await ws.get(params.id!).summary.get() }));
  r.post("/api/projects/:id/changes/summary", async ({ params, req }) => {
    const body = await readJsonBody<{ model?: string }>(req);
    return { summary: await ws.get(params.id!).summary.start(modelOf(body.model)) };
  });

  // ---- PR/MR のコメント（読むだけ） ----
  r.get("/api/projects/:id/review", async ({ params, query }) => {
    const p = ws.get(params.id!);
    if (p.info.checkout?.kind !== "request") throw new HttpError(400, "PR・MR を取り出したものではありません");
    return p.review.get(query.get("refresh") === "1");
  });
}
