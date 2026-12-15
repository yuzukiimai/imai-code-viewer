// サーバー全体の設定。環境変数で替えられるものはここに集める。
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ModelOption } from "../shared/types.ts";

/**
 * 既定のポート。よく使われる番号（3000・4317・5173・8080 など）と重ならないよう、47000 台にしている。
 * vite.config.ts も同じ値を使う
 */
export const DEFAULT_PORT = 47317;
export const DEFAULT_DEV_PORT = 47318;

export type Config = {
  /** 保存データの置き場所。アプリのコードとは分ける（アプリを入れ直しても質問が消えないように） */
  dataHome: string;
  host: string;
  port: number;
  /** 開発中（Vite の devPort から呼ばれる）なら true */
  dev: boolean;
  /** 開発中に Vite が画面を返すポート */
  devPort: number;
  /** claude のコマンド。テストでは偽物に替える */
  claudeCommand: string;
  claudeTimeoutMs: number;
  /** GitHub・GitLab のコマンド。テストでは偽物に替える */
  ghCommand: string;
  glabCommand: string;
  maxFileBytes: number;
  /** コードの変換のルール（md）の置き場所。既定はアプリのフォルダの rules/（git で管理する） */
  rulesDir: string;
};

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const env = process.env;
  return {
    dataHome: resolve(env.ICV_HOME ?? join(homedir(), ".imai-code-viewer")),
    host: env.ICV_HOST ?? "127.0.0.1",
    port: Number(env.ICV_PORT ?? DEFAULT_PORT),
    dev: false,
    devPort: Number(env.ICV_DEV_PORT ?? DEFAULT_DEV_PORT),
    claudeCommand: env.ICV_CLAUDE ?? "claude",
    claudeTimeoutMs: 5 * 60 * 1000,
    ghCommand: env.ICV_GH ?? "gh",
    glabCommand: env.ICV_GLAB ?? "glab",
    maxFileBytes: 1024 * 1024,
    rulesDir: resolve(env.ICV_RULES ?? fileURLToPath(new URL("../../rules", import.meta.url))),
    ...overrides,
  };
}

/** 選べるモデル。"" は claude の既定のモデル */
export const MODELS: ModelOption[] = [
  { id: "", label: "既定" },
  { id: "claude-fable-5-2", label: "Fable 5.2" },
  { id: "claude-opus-5-5", label: "Opus 5.5" },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5" },
  { id: "claude-haiku-5-5", label: "Haiku 5.5" },
];

export const modelOf = (v: unknown): string => (MODELS.some((m) => m.id === v) ? (v as string) : "");
