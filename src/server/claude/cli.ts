// claude（Claude Code の CLI）を動かすときの共通の決まり。
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

/**
 * 安全のために必ず付けるもの。
 * - --restricted: 作業フォルダの外を読ませない。見ているフォルダに入っている .claude/settings.json のフックなどを効かせない
 * - --strict-mcp-config: .mcp.json の MCP サーバーを使わない
 */
const SAFE_ARGS = ["--restricted", "--strict-mcp-config"];

/** 読むだけの道具 */
export const READ_ONLY_TOOLS = "Read,Grep,Glob";

/** 指示文は標準入力で渡す（引数だと、- で始まる文がオプションとして読まれたり、長さの上限を超えたりする） */
export function spawnClaude(command: string, args: string[], prompt: string, cwd: string): ChildProcessWithoutNullStreams {
  const child = spawn(command, ["-p", ...SAFE_ARGS, ...args], { cwd, stdio: ["pipe", "pipe", "pipe"] });
  child.stdin.on("error", () => {}); // claude が見つからないときなど。エラーは child の error で扱う
  child.stdin.end(prompt);
  return child;
}
