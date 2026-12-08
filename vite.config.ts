// 画面（src/web）のビルドと開発用サーバーの設定。
// 開発中は Vite（47318）が画面を返し、/api は Node のサーバー（47317）へ中継する。
import { defineConfig } from "vite";
import { DEFAULT_DEV_PORT, DEFAULT_PORT } from "./src/server/config.ts";

const API_PORT = Number(process.env.ICV_PORT ?? DEFAULT_PORT);
const DEV_PORT = Number(process.env.ICV_DEV_PORT ?? DEFAULT_DEV_PORT);

export default defineConfig({
  root: "src/web",
  build: { outDir: "../../dist/web", emptyOutDir: true },
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  server: {
    host: "127.0.0.1",
    port: DEV_PORT,
    // 使われていたら、別の番号に逃げずに止まる（API の側が許す番号とずれないように）
    strictPort: true,
    proxy: { "/api": { target: `http://127.0.0.1:${API_PORT}`, changeOrigin: true } },
  },
});
