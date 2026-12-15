// サーバーのテストの道具。待ち受けずに handler を直接呼ぶ。
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../../src/server/app.ts";
import { loadConfig } from "../../src/server/config.ts";

const FAKE_CLAUDE = fileURLToPath(new URL("../fixtures/fake-claude.mjs", import.meta.url));
/** 偽の gh・glab（1 つの台本で両方の振りをする） */
const FAKE_HOST = fileURLToPath(new URL("../fixtures/fake-host.mjs", import.meta.url));
export const PORT = 4999;

/** 使い捨てのフォルダに、ファイルを書く。git: true なら git のリポジトリにする */
export function makeFolder(files: Record<string, string>, opts: { git?: boolean } = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "icv-folder-"));
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), text);
  }
  if (opts.git) {
    const git = (...a: string[]) => execFileSync("git", a, { cwd: dir, stdio: "ignore" });
    git("init", "-q");
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "init");
  }
  return dir;
}

export function makeApp() {
  const dataHome = mkdtempSync(join(tmpdir(), "icv-home-"));
  const log = join(dataHome, "fake-claude.log");
  process.env.ICV_FAKE_LOG = log;
  // 変換のルールは、本物（アプリの rules/）を書き換えないよう、使い捨ての写しを使う
  const rulesDir = join(dataHome, "rules");
  cpSync(fileURLToPath(new URL("../../rules", import.meta.url)), rulesDir, { recursive: true });
  const config = loadConfig({ dataHome, port: PORT, claudeCommand: FAKE_CLAUDE, ghCommand: FAKE_HOST, glabCommand: FAKE_HOST, rulesDir });
  const app = createApp(config);
  return {
    app,
    dataHome,
    log,
    close() {
      app.workspace.closeAll();
      rmSync(dataHome, { recursive: true, force: true });
    },
  };
}

export type Res = { status: number; body: any; headers?: Record<string, string> };

/** handler を直接呼ぶ */
export async function call(
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Res> {
  const req = new IncomingMessage(new Socket());
  req.method = method;
  req.url = path;
  req.headers = { host: `127.0.0.1:${PORT}`, ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers };
  if (body !== undefined) req.push(JSON.stringify(body));
  req.push(null);
  const res = new ServerResponse(req);
  const chunks: Buffer[] = [];
  let status = 0;
  let resHeaders: Record<string, string> = {};
  const done = new Promise<void>((ok) => {
    res.writeHead = ((s: number, h?: Record<string, string>) => {
      status = s;
      if (h && typeof h === "object") resHeaders = h;
      return res;
    }) as typeof res.writeHead;
    res.write = ((c: string | Buffer) => {
      chunks.push(Buffer.from(c));
      return true;
    }) as typeof res.write;
    res.end = ((c?: string | Buffer) => {
      if (c) chunks.push(Buffer.from(c));
      ok();
      return res;
    }) as typeof res.end;
  });
  await handler(req, res);
  await done;
  const text = Buffer.concat(chunks).toString("utf8");
  // JSON でない返事（PDF・画像など）は、文字のまま返す
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status, body: parsed, headers: resHeaders } as Res;
}

/** 条件がそろうまで待つ */
export async function waitFor<T>(fn: () => Promise<T | undefined | null | false>, ms = 5000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("待ちきれませんでした");
    await new Promise((r) => setTimeout(r, 30));
  }
}
