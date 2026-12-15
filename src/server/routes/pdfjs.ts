// pdf.js（PDF を画面で描く部品）が、PDF を描くときに読みに来るファイルを返す。
// - cmaps: 日本語などの文字の対応表（PDF に字の形が入っていないとき）
// - standard_fonts: PDF に入っていない基本の字の形
// - wasm・iccs: 一部の画像の形式・色の変換
// どれも node_modules/pdfjs-dist の中にあるもの。決まったフォルダの、名前だけで選ぶ（ほかの場所は返さない）
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { HttpError } from "../http/respond.ts";
import type { Router } from "../http/router.ts";

const DIRS = new Set(["cmaps", "standard_fonts", "wasm", "iccs"]);
const NAME = /^[\w.-]+$/;
const TYPES: Record<string, string> = {
  bcmap: "application/octet-stream",
  pfb: "application/octet-stream",
  ttf: "font/ttf",
  wasm: "application/wasm",
  js: "text/javascript",
  icc: "application/vnd.iccprofile",
};

let root: string | null | undefined;
const pdfjsRoot = () => {
  if (root === undefined) {
    try {
      root = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
    } catch {
      root = null;
    }
  }
  return root;
};

export function registerPdfjsRoutes(r: Router) {
  r.get("/api/pdfjs/:dir/:name", ({ params, res }) => {
    const dir = params.dir ?? "";
    const name = params.name ?? "";
    const type = TYPES[name.split(".").at(-1) ?? ""];
    const base = pdfjsRoot();
    if (!DIRS.has(dir) || !NAME.test(name) || name.startsWith(".") || !type || !base) throw new HttpError(404, "ありません");
    let bytes: Buffer;
    try {
      bytes = readFileSync(join(base, dir, name));
    } catch {
      throw new HttpError(404, "ありません");
    }
    res.writeHead(200, { "content-type": type, "cache-control": "max-age=86400", "x-content-type-options": "nosniff" });
    res.end(bytes);
    return undefined;
  });
}
