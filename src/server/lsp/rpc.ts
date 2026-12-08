// 言語サーバーとの JSON-RPC。標準入出力で「Content-Length: n\r\n\r\n」に続けて JSON を送り合う（LSP の決まり）。
import type { ChildProcessWithoutNullStreams } from "node:child_process";

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout };
type Message = { id?: number | string; method?: string; params?: unknown; result?: unknown; error?: { message: string } };

/** 言語サーバーから聞かれたことへの答え。知らないことには null を返す（多くのサーバーはそれで動く） */
function answerServerRequest(m: Message): unknown {
  if (m.method === "workspace/configuration") {
    const items = (m.params as { items?: unknown[] })?.items ?? [];
    return items.map(() => null);
  }
  return null;
}

export function createRpc(child: ChildProcessWithoutNullStreams) {
  let buf = Buffer.alloc(0);
  let nextId = 1;
  const pending = new Map<number, Pending>();

  const send = (m: object) => {
    const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...m }), "utf8");
    child.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
    child.stdin.write(body);
  };

  const onMessage = (m: Message) => {
    if (m.method && m.id !== undefined) {
      send({ id: m.id, result: answerServerRequest(m) });
      return;
    }
    if (m.method) return; // 知らせ（ログ・診断など）は使わない
    const p = typeof m.id === "number" ? pending.get(m.id) : undefined;
    if (!p) return;
    pending.delete(m.id as number);
    clearTimeout(p.timer);
    if (m.error) p.reject(new Error(m.error.message));
    else p.resolve(m.result);
  };

  child.stdout.on("data", (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      const end = buf.indexOf("\r\n\r\n");
      if (end < 0) return;
      const len = Number(/Content-Length:\s*(\d+)/i.exec(buf.subarray(0, end).toString("ascii"))?.[1]);
      if (!Number.isFinite(len)) {
        buf = buf.subarray(end + 4);
        continue;
      }
      if (buf.length < end + 4 + len) return;
      const body = buf.subarray(end + 4, end + 4 + len).toString("utf8");
      buf = buf.subarray(end + 4 + len);
      try {
        onMessage(JSON.parse(body) as Message);
      } catch {
        // 読めない知らせは捨てる
      }
    }
  });

  const failAll = (e: Error) => {
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.reject(e);
    }
    pending.clear();
  };
  child.on("exit", () => failAll(new Error("言語サーバーが止まりました")));
  child.stdin.on("error", () => {}); // 止まったあとに書いても落ちないように

  return {
    request<T>(method: string, params: unknown, timeoutMs: number): Promise<T> {
      const id = nextId++;
      return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          send({ method: "$/cancelRequest", params: { id } });
          reject(new Error("言語サーバーの答えが遅すぎます"));
        }, timeoutMs);
        pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
        send({ id, method, params });
      });
    },
    notify(method: string, params: unknown) {
      send({ method, params });
    },
  };
}

export type Rpc = ReturnType<typeof createRpc>;
