// フォルダを選ぶ画面のために、フォルダの中のフォルダを一覧にする。
// ブラウザからは手元のフォルダの場所を知れないので、サーバーが代わりに見る。
import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { BrowseResult } from "../../shared/types.ts";
import { HttpError } from "../http/respond.ts";

export function browse(path: string | null): BrowseResult {
  const abs = resolve(path || homedir());
  if (!existsSync(abs) || !statSync(abs).isDirectory()) throw new HttpError(400, "フォルダが見つかりません");
  let entries;
  try {
    entries = readdirSync(abs, { withFileTypes: true });
  } catch {
    throw new HttpError(403, "このフォルダは読めません");
  }
  const dirs = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules")
    .map((e) => {
      const p = join(abs, e.name);
      return { name: e.name, path: p, isGit: existsSync(join(p, ".git")) };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const parent = dirname(abs);
  return { path: abs, parent: parent === abs ? null : parent, dirs };
}
