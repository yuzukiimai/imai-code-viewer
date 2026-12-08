// git・gh・glab などのコマンドを動かす。シェルは通さない（引数に変な文字があっても、そのまま渡る）。
import { execFile } from "node:child_process";

export class CommandError extends Error {}

export function run(command: string, args: string[], cwd: string, opts: { timeoutMs?: number } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { cwd, timeout: opts.timeoutMs ?? 60_000, maxBuffer: 128 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", NO_COLOR: "1" } },
      (err, stdout, stderr) => {
        if (err) {
          const why = String(stderr || err.message).trim().split("\n").slice(-4).join("\n").slice(0, 500);
          reject(new CommandError(`${command} ${args[0] ?? ""}: ${why}`));
        } else resolve(String(stdout));
      },
    );
  });
}

export const git = (cwd: string, args: string[], opts?: { timeoutMs?: number }) => run("git", args, cwd, opts);
