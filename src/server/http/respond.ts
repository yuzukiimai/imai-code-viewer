// 応答を返す道具と、HTTP のエラー。
import type { IncomingMessage, ServerResponse } from "node:http";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) {
    res.end(); // もう送り始めていたら、二重に送らない
    return;
  }
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

const MAX_BODY = 100_000;

/** 本文を JSON のオブジェクトとして読む */
export async function readJsonBody<T = Record<string, unknown>>(req: IncomingMessage): Promise<T> {
  let raw = "";
  // 文字の途中で切れて届いても、崩れないようにする
  req.setEncoding("utf8");
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY) throw new HttpError(413, "本文が大きすぎます（100KB まで）");
  }
  if (!raw) return {} as T;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    throw new HttpError(400, "本文が JSON ではありません");
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new HttpError(400, "本文は JSON のオブジェクトにしてください");
  return v as T;
}
