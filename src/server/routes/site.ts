// HTML のプレビュー用に、フォルダの中のファイルを、パスの形の URL でそのまま返す。
//   /api/projects/:id/site/docs/report.html → フォルダの docs/report.html
// パスの形にしているのは、HTML の中の相対パス（style.css・img/a.png など）を、そのまま読めるようにするため。
//
// 守り（フォルダの中の HTML は、このアプリが書いたものではないので、信用しない）:
// - 返すのは、ファイルの一覧にあるものだけ（.gitignore で外したもの・フォルダの外・リンクの先は返さない）
// - .gitignore で外した HTML（dist/・coverage/ など）は、別の URL で返す: /api/projects/:id/site-ignored/<鍵>/coverage/index.html
//   鍵は画面が ignored-site で受け取る、当てられない文字。ふつうの HTML のスクリプトは鍵を知れないので、外したファイルを読めない。
//   鍵で読める外したファイルは、その HTML が入っている「丸ごと外したフォルダ」の中だけ（無ければ、その HTML だけ）
// - どのファイルにも CSP の sandbox を付ける。スクリプトは動くが、このアプリとは別の「どこでもない」相手として動くので、
//   アプリの API を呼べない（POST はアプリの画面からでないと断り、GET の中身も読めない）。フォームの送信・ポップアップ・上の画面の移動もできない
// - 外への通信（fetch など）はさせず、外のサイトのスクリプト・画像・字の形も読ませない（読めるのはこのサーバーの中のものと、埋め込みの data: だけ）
// - ほかのサイトには埋め込ませない
import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { FileSource } from "../files/file-source.ts";
import { HttpError } from "../http/respond.ts";
import type { Router } from "../http/router.ts";
import type { Workspace } from "../projects/workspace.ts";
import { PICK_SCRIPT } from "./site-pick.ts";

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

/** 外したファイルを読める範囲。そのファイルが入っている、一覧のファイルが 1 つも無い、いちばん上のフォルダ。無ければそのファイルだけ */
export function ignoredScope(path: string, list: string[]): string {
  const parts = path.split("/");
  for (let i = 1; i < parts.length; i++) {
    const dir = `${parts.slice(0, i).join("/")}/`;
    if (!list.some((f) => f.startsWith(dir))) return dir;
  }
  return path;
}

export function registerSiteRoutes(r: Router, ws: Workspace) {
  /** 鍵 → 読める範囲。サーバーを止めると消える（画面はプレビューを出すたびに受け取る） */
  const grants = new Map<string, { id: string; scope: string }>();

  /** フォルダを指したら、その中の index.html */
  const filePath = (rest: string | undefined) => (!rest || rest.endsWith("/") ? `${rest ?? ""}index.html` : rest);

  // .gitignore で外した HTML のプレビューに使う鍵
  r.get("/api/projects/:id/ignored-site", ({ params, query }) => {
    const id = params.id!;
    const path = query.get("path") ?? "";
    const files = ws.get(id).files;
    if (!/\.html?$/i.test(path) || files.listed(path) || !files.has(path)) throw new HttpError(404, "外した HTML のファイルではありません");
    const scope = ignoredScope(path, files.list());
    for (const [key, g] of grants) if (g.id === id && g.scope === scope) return { key };
    const key = randomBytes(24).toString("base64url");
    grants.set(key, { id, scope });
    return { key };
  });
  r.get("/api/projects/:id/site-ignored/:key/*", ({ params, req, res }) => {
    const path = filePath(params.rest);
    const g = grants.get(params.key!);
    const files = ws.get(params.id!).files;
    const inScope = !!g && (g.scope.endsWith("/") ? path.startsWith(g.scope) : path === g.scope);
    if (!g || g.id !== params.id || (!inScope && !files.listed(path))) throw new HttpError(404, "このフォルダのファイルではありません");
    return send(files, path, req, res);
  });
  r.get("/api/projects/:id/site/*", ({ params, req, res }) => {
    const path = filePath(params.rest);
    const files = ws.get(params.id!).files;
    // .gitignore で外したファイルは返さない（HTML の中のスクリプトに、手元だけのファイルを読ませない）
    if (!files.listed(path)) throw new HttpError(404, "このフォルダのファイルではありません");
    return send(files, path, req, res);
  });
}

/** 決まり（CSP など）を付けて、ファイルを送る */
function send(files: FileSource, path: string, req: IncomingMessage, res: ServerResponse): undefined {
  const at = files.locate(path);
  if ("error" in at) throw new HttpError(at.status, at.error);
  const ext = path.split(".").at(-1)?.toLowerCase() ?? "";
  // アプリの枠の中で開いた HTML にだけ、選んだ文字を知らせるスクリプトを足す（別のタブで開いたときは、元のまま）
  const extra = /^html?$/.test(ext) && req.headers["sec-fetch-dest"] === "iframe" ? PICK_SCRIPT : "";
  res.writeHead(200, {
    "content-type": TYPES[ext] ?? "application/octet-stream",
    "content-length": String(at.size + extra.length),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "content-security-policy": SITE_CSP,
    "referrer-policy": "no-referrer",
  });
  if (at.size === 0) {
    res.end(extra);
    return undefined;
  }
  const stream = createReadStream(at.abs);
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  if (extra) stream.on("end", () => res.end(extra));
  stream.pipe(res, { end: !extra });
  return undefined;
}
