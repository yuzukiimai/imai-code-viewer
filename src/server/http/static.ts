// ビルドした画面（dist/web）を返す。開発中は Vite が返すので使わない。
import { existsSync, readFileSync, statSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  // pdf.js の worker（PDF を裏で読む）。JS として返さないと、ブラウザが動かさない
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

export function createStaticHandler(dir: string) {
  const base = resolve(dir);
  return (path: string, res: ServerResponse): boolean => {
    if (!existsSync(base)) return false;
    let file = resolve(join(base, decodeURIComponent(path)));
    if (file !== base && !file.startsWith(base + sep)) return false;
    // 画面の中の道（/p/xxx など）は、すべて index.html を返す
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(base, "index.html");
    if (!existsSync(file)) return false;
    const headers: Record<string, string> = {
      "content-type": TYPES[extname(file)] ?? "application/octet-stream",
      "x-frame-options": "DENY",
      "x-content-type-options": "nosniff",
      // ビルドで名前にハッシュが付くもの（assets/）だけ長く覚えさせる
      "cache-control": file.includes(`${sep}assets${sep}`) ? "public, max-age=31536000, immutable" : "no-store",
    };
    res.writeHead(200, headers);
    res.end(readFileSync(file));
    return true;
  };
}

export const hasBuiltWeb = (dir: string) => existsSync(join(dir, "index.html"));
