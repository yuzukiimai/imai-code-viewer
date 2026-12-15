// コードの変換のルール（md）。アプリのフォルダの rules/ に置き（設定の rulesDir）、変換のたびに読み直す（書き換えたらすぐ効く）。
// git で管理するので、前の中身に戻すのは git で行う。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ConvertKind, ConvertRules } from "../../shared/types.ts";
import { HttpError } from "../http/respond.ts";

const FILE_NAME: Record<ConvertKind, string> = { js: "to-js.md", easy: "easy.md" };
const MAX_BYTES = 50_000;

export const isConvertKind = (v: unknown): v is ConvertKind => v === "js" || v === "easy";

const rulesFile = (rulesDir: string, kind: ConvertKind) => join(rulesDir, FILE_NAME[kind]);

export function readRules(rulesDir: string, kind: ConvertKind): ConvertRules {
  const file = rulesFile(rulesDir, kind);
  if (!existsSync(file)) throw new HttpError(500, `ルールのファイルがありません: ${file}`);
  return { kind, text: readFileSync(file, "utf8"), file };
}

export function saveRules(rulesDir: string, kind: ConvertKind, text: string): ConvertRules {
  if (!text.trim()) throw new HttpError(400, "ルールが空です");
  if (Buffer.byteLength(text) > MAX_BYTES) throw new HttpError(400, "ルールが長すぎます（50KB まで）");
  readRules(rulesDir, kind); // あることを確かめる
  writeFileSync(rulesFile(rulesDir, kind), text);
  return readRules(rulesDir, kind);
}
