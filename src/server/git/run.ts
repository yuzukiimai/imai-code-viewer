// git・gh・glab などのコマンドを動かす。シェルは通さない（引数に変な文字があっても、そのまま渡る）。
import { execFile } from "node:child_process";

export class CommandError extends Error {}

export type RunOptions = { timeoutMs?: number; env?: Record<string, string>; /** 失敗したとき、エラーの文の終わりから何行を伝えるか */ errorLines?: number };

export function run(command: string, args: string[], cwd: string, opts: RunOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { cwd, timeout: opts.timeoutMs ?? 60_000, maxBuffer: 128 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", NO_COLOR: "1", ...opts.env } },
      (err, stdout, stderr) => {
        if (err) {
          const why = String(stderr || err.message).trim().split("\n").slice(-(opts.errorLines ?? 4)).join("\n").slice(0, opts.errorLines ? 4000 : 500);
          reject(new CommandError(`${command} ${args[0] ?? ""}: ${why}`));
        } else resolve(String(stdout));
      },
    );
  });
}

export const git = (cwd: string, args: string[], opts?: RunOptions) => run("git", args, cwd, opts);
