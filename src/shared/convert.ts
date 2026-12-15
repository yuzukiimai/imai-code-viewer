// コードの変換（TypeScript → JavaScript・やさしい書き方）の、サーバーと画面の両方で使う決まり。
import type { ConvertKind } from "./types.ts";

export const CONVERT_LABEL: Record<ConvertKind, string> = { js: "JavaScript", easy: "やさしい書き方" };

const TS = /\.(ts|tsx|mts|cts)$/i;
const JS_OR_TS = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i;

/** そのファイルでできる変換（型の宣言だけのファイル .d.ts は除く） */
export function convertKindsFor(path: string): ConvertKind[] {
  if (/\.d\.[mc]?ts$/i.test(path)) return [];
  const kinds: ConvertKind[] = [];
  if (TS.test(path)) kinds.push("js");
  if (JS_OR_TS.test(path)) kinds.push("easy");
  return kinds;
}

/** 変換したコードのファイル名（色付けと、見せる名前に使う）。JS にするときは拡張子を替える */
export function convertedName(path: string, kind: ConvertKind): string {
  if (kind !== "js") return path;
  return path.replace(/\.(m|c)?ts(x)?$/i, (_, mc: string | undefined, x: string | undefined) => `.${mc ?? ""}js${x ?? ""}`);
}

/** タブの名前の中身（map=conv:js:src/a.ts） */
export const convertKey = (kind: ConvertKind, path: string) => `conv:${kind}:${path}`;

export function parseConvertKey(key: string): { kind: ConvertKind; path: string } | null {
  const m = key.match(/^conv:(js|easy):(.+)$/);
  return m ? { kind: m[1] as ConvertKind, path: m[2]! } : null;
}
