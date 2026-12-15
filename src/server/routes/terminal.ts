// ターミナルの道: 一覧・開く・出力をつなぐ（SSE）・キーの入力・大きさ・閉じる。
import { HttpError, readJsonBody } from "../http/respond.ts";
import type { Router } from "../http/router.ts";
import type { Workspace } from "../projects/workspace.ts";
import type { TerminalService } from "../terminal/terminal-service.ts";

export function registerTerminalRoutes(r: Router, ws: Workspace, terms: TerminalService) {
  r.get("/api/projects/:id/terminals", ({ params }) => ({ terminals: terms.list(params.id!) }));
  // そのプロジェクトのフォルダで開く
  r.post("/api/projects/:id/terminals", async ({ params, req }) => {
    const p = ws.get(params.id!);
    const body = await readJsonBody<{ cols?: number; rows?: number }>(req);
    return { terminal: terms.open(params.id!, p.info.root, { cols: Number(body.cols), rows: Number(body.rows) }) };
  });
  // そのプロジェクトの全部のターミナルの出力（SSE。1 本で id 付き）
  r.get("/api/projects/:id/terminals/stream", ({ params, res }) => {
    ws.get(params.id!);
    terms.attach(params.id!, res);
    return undefined;
  });
  r.post("/api/terminals/:tid/input", async ({ params, req }) => {
    const body = await readJsonBody<{ data?: string }>(req);
    if (!terms.input(params.tid!, String(body.data ?? ""))) throw new HttpError(404, "ターミナルがありません（終わっています）");
    return { ok: true };
  });
  r.post("/api/terminals/:tid/resize", async ({ params, req }) => {
    const body = await readJsonBody<{ cols?: number; rows?: number }>(req);
    terms.resize(params.tid!, Number(body.cols), Number(body.rows));
    return { ok: true };
  });
  r.delete("/api/terminals/:tid", ({ params }) => ({ ok: terms.close(params.tid!) }));
}
