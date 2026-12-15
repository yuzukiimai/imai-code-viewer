// コードの変換のルール（md）。保存データの場所の rules/ に置き、変換のたびに読み直す（書き換えたらすぐ効く）。
// 無ければ、本体のはじめの中身（convert-rules/〇〇.md）を写す。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ConvertKind, ConvertRules } from "../../shared/types.ts";
import { HttpError } from "../http/respond.ts";

const FILE_NAME: Record<ConvertKind, string> = { js: "to-js.md", easy: "easy.md" };
const MAX_BYTES = 50_000;

export const isConvertKind = (v: unknown): v is ConvertKind => v === "js" || v === "easy";

const defaultText = (kind: ConvertKind) => readFileSync(new URL(`./convert-rules/${FILE_NAME[kind]}`, import.meta.url), "utf8");
const rulesFile = (dataHome: string, kind: ConvertKind) => join(dataHome, "rules", FILE_NAME[kind]);

export function readRules(dataHome: string, kind: ConvertKind): ConvertRules {
  const file = rulesFile(dataHome, kind);
  if (!existsSync(file)) {
    mkdirSync(join(dataHome, "rules"), { recursive: true });
    writeFileSync(file, defaultText(kind));
  }
  const text = readFileSync(file, "utf8");
  return { kind, text, file, isDefault: text === defaultText(kind) };
}

export function saveRules(dataHome: string, kind: ConvertKind, text: string): ConvertRules {
  if (!text.trim()) throw new HttpError(400, "ルールが空です");
  if (Buffer.byteLength(text) > MAX_BYTES) throw new HttpError(400, "ルールが長すぎます（50KB まで）");
  readRules(dataHome, kind); // フォルダを作る
  writeFileSync(rulesFile(dataHome, kind), text);
  return readRules(dataHome, kind);
}

export function resetRules(dataHome: string, kind: ConvertKind): ConvertRules {
  return saveRules(dataHome, kind, defaultText(kind));
}
