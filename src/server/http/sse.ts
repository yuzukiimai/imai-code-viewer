// SSE（Server-Sent Events）。サーバーからブラウザへ、つないだまま知らせを送る。
// プロジェクトごとに、つないでいるブラウザを分けて持つ。
import type { ServerResponse } from "node:http";
import type { ServerEvent } from "../../shared/types.ts";

const PING_MS = 25_000;

export function createEventHub() {
  const clients = new Set<ServerResponse>();
  const write = (res: ServerResponse, e: ServerEvent) => res.write(`data: ${JSON.stringify(e)}\n\n`);
  return {
    emit(e: ServerEvent) {
      for (const res of clients) write(res, e);
    },
    /** つなぐ。initial は、つないだ直後に送る知らせ（回答の途中経過など） */
    attach(res: ServerResponse, initial: ServerEvent[] = []) {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      res.write(": connected\n\n");
      for (const e of initial) write(res, e);
      clients.add(res);
      const ping = setInterval(() => res.write(": ping\n\n"), PING_MS);
      res.on("close", () => {
        clearInterval(ping);
        clients.delete(res);
      });
    },
  };
}

export type EventHub = ReturnType<typeof createEventHub>;
