// ファイルの種類。検索の結果・変わったファイルの一覧を分けるのと、まとめて日本語化で訳すものを選ぶのに使う。
// - code: コード / test: テスト / doc: 文書 / config: 設定ファイル / noise: 自動で作られるファイル・ロックファイル / other: そのほか（画像など）
export type FileKind = "code" | "test" | "doc" | "config" | "noise" | "other";

const CODE_EXT = /\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|kts|rb|php|cs|c|h|cc|cpp|hpp|swift|scala|sh|bash|zsh|sql|vue|svelte|css|scss|less|html|lua|dart|ex|exs|erl|hs|ml|clj|r|pl|fk)$/i;
const CONFIG_EXT = /\.(?:ya?ml|toml|json|jsonc|ini|conf|env\.example)$|(?:^|\/)(?:Dockerfile|Makefile|\.gitignore|\.dockerignore|\.npmrc|\.editorconfig)$/i;
const DOC_EXT = /\.(?:md|mdx|markdown|txt|rst|adoc)$/i;
const NOISE = /(?:^|\/)(?:pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|Cargo\.lock|go\.sum|poetry\.lock|uv\.lock|composer\.lock|Gemfile\.lock)$|\.min\.[jc]ss?$|\.map$|\.gen\.[cm]?[jt]sx?$|\.snap$|(?:^|\/)(?:dist|build|vendor|generated|__generated__|__snapshots__)\//i;
const TEST = /(^|\/)(test|tests|__tests__|spec|e2e)\/|\.(test|spec)\.[^.]+$/i;

/** ビルドなどの設定（vite.config.ts など）と、開発環境・CI のフォルダの中は、コードでも設定ファイル */
const CONFIG_CODE = /(?:^|\/)[^/]*\.config\.[cm]?[jt]s$|^\.(?:devcontainer|vscode|gitlab|github|githooks|husky)\//;

export function fileKind(path: string): FileKind {
  if (NOISE.test(path)) return "noise";
  if (CODE_EXT.test(path) && TEST.test(path)) return "test";
  // docs/ の下は、どれも文書
  if (DOC_EXT.test(path) || /^docs?\//.test(path)) return "doc";
  if (CONFIG_EXT.test(path) || CONFIG_CODE.test(path)) return "config";
  if (CODE_EXT.test(path)) return "code";
  return "other";
}

/** 種類の名前と並び（コードを先に。テスト・文書・設定・自動で作られるものは後ろ） */
export const KIND_ORDER: { kind: FileKind; label: string }[] = [
  { kind: "code", label: "コード" },
  { kind: "test", label: "テスト" },
  { kind: "doc", label: "文書" },
  { kind: "config", label: "設定ファイル" },
  { kind: "other", label: "そのほか" },
  { kind: "noise", label: "自動で作られるファイル・ロックファイル" },
];

/** 「変更」での並び（コードのあとに設定・テスト・文書・自動で作られるもの） */
export const CHANGE_KIND_ORDER: { kind: FileKind; label: string; open: boolean }[] = [
  { kind: "config", label: "設定ファイル（依存・TypeScript・ビルド・CI・開発環境など）", open: true },
  { kind: "test", label: "テスト", open: false },
  { kind: "doc", label: "文書", open: false },
  { kind: "noise", label: "自動で作られるファイル・ロックファイル（読まなくてよい）", open: false },
];
