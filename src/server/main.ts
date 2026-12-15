// サーバーの起動。
//   pnpm start [フォルダ] [--port 47317] [--no-open] [--dev]（node src/server/main.ts と同じ）
// フォルダを渡すと、そのフォルダを開いた状態でブラウザを開く。渡さなければフォルダを選ぶ画面から始まる。
// 起動し直したときは、前から開いている画面がつなぎ直してくるので、少し待ってつながりが来なければだけブラウザを開く。
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { parseArgs } from "node:util";
import { createApp, WEB_DIST } from "./app.ts";
import { loadConfig } from "./config.ts";
import { hasBuiltWeb } from "./http/static.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: "string" },
    "no-open": { type: "boolean", default: false },
    dev: { type: "boolean", default: false },
  },
});

const config = loadConfig({
  dev: values.dev,
  ...(values.port ? { port: Number(values.port) } : {}),
});
const app = createApp(config);

let startPath = "/";
const folder = positionals[0];
if (folder) {
  try {
    const info = app.workspace.openFolder(folder);
    startPath = `/p/${info.id}`;
  } catch (e) {
    console.error(`フォルダを開けませんでした: ${(e as Error).message}`);
    process.exit(1);
  }
}

if (!config.dev && !hasBuiltWeb(WEB_DIST)) {
  console.error("画面がビルドされていません。先に `pnpm build` を実行してください（開発中は `pnpm dev`）。");
  process.exit(1);
}

/** 起動してから、画面からの問い合わせが来たか（来たら、開いている画面があるのでブラウザを開かない） */
let visited = false;
const server = createServer((req, res) => {
  visited = true;
  void app.handler(req, res);
});
server.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code === "EADDRINUSE") {
    console.error(`ポート ${config.port} はほかのもので使われています。--port か ICV_PORT で別の番号を指定してください。`);
  } else {
    console.error(e.message);
  }
  process.exit(1);
});
server.listen(config.port, config.host, () => {
  const base = config.dev ? `http://127.0.0.1:${config.devPort}` : `http://127.0.0.1:${config.port}`;
  const url = `${base}${startPath}`;
  console.log(`Imai-Code-Viewer: ${url}`);
  console.log(`保存データ: ${config.dataHome}`);
  // 開いている画面は 1 秒ほどでつなぎ直してくる（SSE の retry）。少し待って来なければ開く
  if (!values["no-open"] && !config.dev) setTimeout(() => !visited && openBrowser(url), OPEN_WAIT_MS);
});

/** ブラウザを開く前に、開いている画面がつなぎ直してくるのを待つ時間 */
const OPEN_WAIT_MS = 2500;

function openBrowser(url: string) {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

const stop = (code: number) => {
  app.terminals.closeAll();
  app.workspace.closeAll();
  process.exit(code);
};
process.on("SIGINT", () => stop(130));
process.on("SIGTERM", () => stop(143));
