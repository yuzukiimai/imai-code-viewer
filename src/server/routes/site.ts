// HTML のプレビュー用に、フォルダの中のファイルを、パスの形の URL でそのまま返す。
//   /api/projects/:id/site/docs/report.html → フォルダの docs/report.html
// パスの形にしているのは、HTML の中の相対パス（style.css・img/a.png など）を、そのまま読めるようにするため。
//
// 守り（フォルダの中の HTML は、このアプリが書いたものではないので、信用しない）:
// - 返すのは、ファイルの一覧にあるものだけ（.gitignore で外したもの・フォルダの外・リンクの先は返さない）
// - どのファイルにも CSP の sandbox を付ける。スクリプトは動くが、このアプリとは別の「どこでもない」相手として動くので、
//   アプリの API を呼べない（POST はアプリの画面からでないと断り、GET の中身も読めない）。フォームの送信・ポップアップ・上の画面の移動もできない
// - 外への通信（fetch など）はさせず、外のサイトのスクリプト・画像・字の形も読ませない（読めるのはこのサーバーの中のものと、埋め込みの data: だけ）
// - ほかのサイトには埋め込ませない
import { createReadStream } from "node:fs";
import { HttpError } from "../http/respond.ts";
import type { Router } from "../http/router.ts";
import type { Workspace } from "../projects/workspace.ts";

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  map: "application/json; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  xml: "application/xml; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  ico: "image/x-icon",
  bmp: "image/bmp",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  mp4: "video/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  pdf: "application/pdf",
  wasm: "application/wasm",
};

/** フォルダの中の HTML に付ける決まり（上の「守り」） */
export const SITE_CSP = [
  "sandbox allow-scripts",
  "default-src 'self' data: blob:",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:",
  "style-src 'self' 'unsafe-inline' data:",
  "connect-src 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
].join("; ");

export function registerSiteRoutes(r: Router, ws: Workspace) {
  r.get("/api/projects/:id/site/*", ({ params, res }) => {
    let path = params.rest ?? "";
    // フォルダを指したら、その中の index.html
    if (path === "" || path.endsWith("/")) path += "index.html";
    const files = ws.get(params.id!).files;
    // .gitignore で外したファイルは返さない（HTML の中のスクリプトに、手元だけのファイルを読ませない）
    if (!files.listed(path)) throw new HttpError(404, "このフォルダのファイルではありません");
    const at = files.locate(path);
    if ("error" in at) throw new HttpError(at.status, at.error);
    const ext = path.split(".").at(-1)?.toLowerCase() ?? "";
    res.writeHead(200, {
      "content-type": TYPES[ext] ?? "application/octet-stream",
      "content-length": String(at.size),
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": SITE_CSP,
      "referrer-policy": "no-referrer",
    });
    if (at.size === 0) {
      res.end();
      return undefined;
    }
    const stream = createReadStream(at.abs);
    stream.on("error", () => res.destroy());
    res.on("close", () => stream.destroy());
    stream.pipe(res);
    return undefined;
  });
}
