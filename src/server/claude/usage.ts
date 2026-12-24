// Claude の使用量（契約の枠をどれだけ使ったか）を覚える。claude の stream-json の途中に来る rate_limit_event から読む。
// - five_hour（5 時間の枠）と seven_day（7 日間の枠）の使用率（0〜1）と、リセットの時刻（秒）
// - 使用量は claude のアカウントごとなので、プロジェクトをまたいで 1 つ。保存データの場所の usage.json に置く
// - ターミナルで動かした claude の分は、ステータスライン（scripts/claude-statusline.mjs）が usage-terminal.json に書く。新しいほうを使う
// - まとめて日本語化は、これを見て上限の近くで止まる
import { join } from "node:path";
import type { ClaudeUsage, UsageWindow } from "../../shared/types.ts";
import { readJsonFile, writeJsonFile } from "../store/json-file.ts";

const stores = new Map<string, ReturnType<typeof create>>();

function create(dataHome: string) {
  const file = join(dataHome, "usage.json");
  let usage = readJsonFile<ClaudeUsage | null>(file, null);
  const pick = (x: unknown): UsageWindow | null => {
    const w = x as { utilization?: unknown; resetsAt?: unknown } | null;
    return w && typeof w.utilization === "number" ? { utilization: w.utilization, resetsAt: Number(w.resetsAt) || 0 } : null;
  };
  const get = (): ClaudeUsage | null => {
    const t = readJsonFile<ClaudeUsage | null>(join(dataHome, "usage-terminal.json"), null);
    return t?.at && (!usage || t.at > usage.at) ? t : usage;
  };
  return {
    get,
    /** rate_limit_event の rate_limit_info を覚える */
    note(info: unknown) {
      const w = (info as { unifiedWindows?: Record<string, unknown> } | null)?.unifiedWindows;
      if (!w) return;
      usage = { fiveHour: pick(w.five_hour), sevenDay: pick(w.seven_day), at: new Date().toISOString() };
      writeJsonFile(file, usage);
    },
    /** limit（0〜1）以上になっている枠。リセットの時刻を過ぎたものは数えない */
    over(limit: number, now = Date.now() / 1000): { label: string; utilization: number; resetsAt: number }[] {
      const usage = get();
      const names = [["fiveHour", "5 時間の枠"], ["sevenDay", "7 日間の枠"]] as const;
      const out: { label: string; utilization: number; resetsAt: number }[] = [];
      for (const [k, label] of names) {
        const w = usage?.[k];
        if (w && w.utilization >= limit && w.resetsAt > now) out.push({ label, utilization: w.utilization, resetsAt: w.resetsAt });
      }
      return out;
    },
  };
}

export function usageStore(dataHome: string) {
  let s = stores.get(dataHome);
  if (!s) stores.set(dataHome, (s = create(dataHome)));
  return s;
}

export type UsageStore = ReturnType<typeof usageStore>;
