// どの拡張子のファイルを、どの言語サーバーで調べるか。
// - TS・JS は、このアプリに入っている TypeScript 7（tsc --lsp --stdio）を使う。見ているフォルダの TypeScript は使わない
//   （フォルダの中のプログラムを動かさないため）
// - ほかの言語は、プロファイル（profile.json の languageServers）で足す。例: Go の gopls、Python の pyright
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Profile } from "../projects/profile.ts";

export type ServerSpec = {
  /** 画面とログに出す名前 */
  name: string;
  /** 受け持つ拡張子（"." 付き） */
  extensions: string[];
  command: string;
  args: string[];
  /** 拡張子 → LSP の languageId */
  languageIds: Record<string, string>;
};

const TS_LANG: Record<string, string> = {
  ".ts": "typescript", ".mts": "typescript", ".cts": "typescript", ".tsx": "typescriptreact",
  ".js": "javascript", ".mjs": "javascript", ".cjs": "javascript", ".jsx": "javascriptreact",
};

function typescriptSpec(): ServerSpec | null {
  try {
    const pkg = createRequire(import.meta.url).resolve("typescript/package.json");
    return {
      name: "TypeScript",
      extensions: Object.keys(TS_LANG),
      command: process.execPath,
      args: [join(dirname(pkg), "bin", "tsc"), "--lsp", "--stdio"],
      languageIds: TS_LANG,
    };
  } catch {
    return null;
  }
}

/** このプロジェクトで使う言語サーバー。プロファイルに書いたものを先に見る（TS を替えることもできる） */
export function serverSpecs(profile: Profile): ServerSpec[] {
  const fromProfile = (profile.languageServers ?? []).map(
    (s): ServerSpec => ({
      name: s.name,
      extensions: s.extensions,
      command: s.command,
      args: s.args ?? [],
      languageIds: Object.fromEntries(s.extensions.map((e) => [e, s.languageId ?? e.slice(1)])),
    }),
  );
  const ts = typescriptSpec();
  return ts ? [...fromProfile, ts] : fromProfile;
}

export const extOf = (path: string) => {
  const m = /\.[^./]+$/.exec(path);
  return m ? m[0].toLowerCase() : "";
};
