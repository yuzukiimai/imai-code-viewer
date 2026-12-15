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
      // 切れたら 1 秒でつなぎ直してもらう（起動し直したとき、開いていた画面がすぐ戻り、ブラウザを開き直さずに済むように）
      res.write("retry: 1000\n: connected\n\n");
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
