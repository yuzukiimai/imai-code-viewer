// リクエストの処理を組み立てる。テストからは、待ち受けずに handler を直接呼べる。
import type { IncomingMessage, ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import type { Config } from "./config.ts";
import { HttpError, sendJson } from "./http/respond.ts";
import { createRouter } from "./http/router.ts";
import { createRequestGuard } from "./http/security.ts";
import { createStaticHandler } from "./http/static.ts";
import { createRegistry } from "./projects/registry.ts";
import { createWorkspace } from "./projects/workspace.ts";
import { createCheckoutService } from "./checkouts/checkout-service.ts";
import { registerChangeRoutes } from "./routes/changes.ts";
import { registerGitRoutes } from "./routes/git.ts";
import { registerRoutes } from "./routes/index.ts";
import { registerPdfjsRoutes } from "./routes/pdfjs.ts";
import { registerSiteRoutes } from "./routes/site.ts";
import { registerTerminalRoutes } from "./routes/terminal.ts";
import { createTerminalService } from "./terminal/terminal-service.ts";

export const WEB_DIST = fileURLToPath(new URL("../../dist/web", import.meta.url));

export function createApp(config: Config, opts: { terminal?: Parameters<typeof createTerminalService>[0] } = {}) {
  const registry = createRegistry(config.dataHome);
  const workspace = createWorkspace(config, registry);
  const router = createRouter();
  registerRoutes(router, workspace, registry, config.rulesDir, config.dataHome);
  registerChangeRoutes(router, workspace, createCheckoutService({ config, registry, workspace }));
  registerGitRoutes(router, workspace, config);
  const terminals = createTerminalService(opts.terminal);
  registerTerminalRoutes(router, workspace, terminals);
  registerPdfjsRoutes(router);
  registerSiteRoutes(router, workspace);
  const guard = createRequestGuard({
    port: config.port,
    devOrigins: config.dev ? [`http://127.0.0.1:${config.devPort}`, `http://localhost:${config.devPort}`] : [],
  });
  const serveStatic = createStaticHandler(WEB_DIST);

  async function handler(req: IncomingMessage, res: ServerResponse) {
    if (!guard(req)) return sendJson(res, 403, { error: "forbidden" });
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      const hit = router.match(req.method ?? "GET", url.pathname);
      if (hit) {
        const body = await hit.handler({ req, res, params: hit.params, query: url.searchParams });
        if (body !== undefined) sendJson(res, 200, body);
        return;
      }
      if (url.pathname.startsWith("/api/")) return sendJson(res, 404, { error: "not found" });
      if (req.method === "GET" && serveStatic(url.pathname, res)) return;
      sendJson(res, 404, { error: "画面がビルドされていません。pnpm build を実行してください" });
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      sendJson(res, status, { error: String((e as Error)?.message ?? e) });
    }
  }

  return { handler, workspace, registry, terminals };
}
