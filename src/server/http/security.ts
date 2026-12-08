// ほかのサイトからの呼び出し（DNS リバインディング・CSRF）を断る。
// このサーバーは手元のファイルを読めるので、自分の画面からの呼び出しだけを受ける。
import type { IncomingMessage } from "node:http";

export function createRequestGuard(opts: { port: number; devOrigins?: string[] }) {
  const hosts = [`127.0.0.1:${opts.port}`, `localhost:${opts.port}`];
  const origins = [...hosts.map((h) => `http://${h}`), ...(opts.devOrigins ?? [])];
  return (req: IncomingMessage): boolean => {
    if (!hosts.includes(req.headers.host ?? "")) return false;
    if (req.method === "GET" || req.method === "HEAD") return true;
    const origin = req.headers.origin;
    if (origin && !origins.includes(origin)) return false;
    // フォームからの送信（CSRF）を断るため、本文のある呼び出しは JSON だけを受ける。
    // DELETE はフォームから送れず、ほかのサイトの fetch はブラウザが事前に確かめるので、ここでは見ない
    if (req.method === "DELETE") return true;
    return (req.headers["content-type"] ?? "").startsWith("application/json");
  };
}
