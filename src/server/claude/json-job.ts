// claude に資料（日本語訳・ツアー・用語集・コードの変換）を作らせ、答えの JSON（か文）を受け取る。
// 質問と違って途中経過は見せないので、最後の結果だけを読む。途中に来る使用量（rate_limit_event）は覚える（usage.ts）。
import type { Config } from "../config.ts";
import { denyReadRules } from "../files/secrets.ts";
import { READ_ONLY_TOOLS, spawnClaude } from "./cli.ts";
import { usageStore } from "./usage.ts";

const JOB_TIMEOUT_MS = 10 * 60 * 1000;

/** 答えの文から JSON を取り出す（```json で囲まれていても、前後に文があっても読む） */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const s = fenced ? fenced[1]! : text;
  const i = s.search(/[[{]/);
  const j = Math.max(s.lastIndexOf("]"), s.lastIndexOf("}"));
  if (i < 0 || j < i) throw new Error("答えに JSON がありません");
  return JSON.parse(s.slice(i, j + 1));
}

export type JsonJobOptions = { config: Config; root: string; system: string; model?: string };

export function runClaudeJson(prompt: string, o: JsonJobOptions): Promise<unknown> {
  return runClaudeText(prompt, o).then(
    (text) => {
      try {
        return extractJson(text);
      } catch (e) {
        throw new Error(`結果を読み取れませんでした: ${(e as Error).message}`);
      }
    },
  );
}

/** 答えの文をそのまま受け取る（JSON にしない。コードの変換のように、長いコードを返すとき） */
export function runClaudeText(prompt: string, o: JsonJobOptions): Promise<string> {
  return new Promise((resolve, reject) => {
    const args = [
      "--output-format", "stream-json", "--verbose",
      "--tools", READ_ONLY_TOOLS,
      "--allowedTools", READ_ONLY_TOOLS,
      "--disallowedTools", ...denyReadRules(o.config.dataHome),
      "--append-system-prompt", o.system,
    ];
    if (o.model) args.push("--model", o.model);
    const child = spawnClaude(o.config.claudeCommand, args, prompt, o.root);
    let out = "";
    let err = "";
    let result: { result?: string; is_error?: boolean } | null = null;
    const onLine = (line: string) => {
      let j: { type?: string; rate_limit_info?: unknown; result?: string; is_error?: boolean };
      try {
        j = JSON.parse(line);
      } catch {
        return;
      }
      if (j.type === "rate_limit_event") usageStore(o.config.dataHome).note(j.rate_limit_info);
      else if (j.type === "result") result = j;
    };
    child.stdout.on("data", (d) => {
      out += d;
      let i: number;
      while ((i = out.indexOf("\n")) >= 0) {
        onLine(out.slice(0, i));
        out = out.slice(i + 1);
      }
    });
    child.stderr.on("data", (d) => (err += d));
    const timer = setTimeout(() => child.kill("SIGTERM"), JOB_TIMEOUT_MS);
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new Error(`claude を起動できませんでした: ${e.message}`));
    });
    child.on("close", (_code, signal) => {
      clearTimeout(timer);
      if (signal) return reject(new Error("時間がかかりすぎたため止めました"));
      if (out.trim()) onLine(out.trim());
      const r = result as { result?: string; is_error?: boolean } | null;
      try {
        if (!r) throw new Error("答えが届きませんでした");
        if (r.is_error) return reject(new Error(r.result || "claude がエラーを返しました"));
        resolve(String(r.result ?? ""));
      } catch (e) {
        reject(new Error(`結果を読み取れませんでした: ${(e as Error).message}\n${err.slice(-300)}`));
      }
    });
  });
}
