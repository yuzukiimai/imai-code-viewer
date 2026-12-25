// 上の帯の Claude の使用量（5 時間・7 日間の枠）。まとめて日本語化の表示を小さくしたもの。
// 使用量は Claude を使うたびに、サーバーが覚える（ターミナルの claude の分は、ステータスラインが書く。scripts/claude-statusline.mjs）。
// ここでは、タブが見えている間、数秒ごとに読む（自分のサーバーの小さなファイルを読むだけで、Claude には聞かない）。
import { useEffect, useState } from "preact/hooks";
import type { ClaudeUsage, UsageWindow } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { useWorkspace } from "../workspace/context.ts";

const POLL_MS = 5000;

/** まとめて日本語化が止まる使用率。これ以上は赤 */
const WARN = 0.9;

/** 戻る時刻。今日なら時刻だけ、ほかの日なら日付も */
const time = (sec: number) => {
  const d = new Date(sec * 1000);
  const today = d.toDateString() === new Date().toDateString();
  return d.toLocaleString("ja-JP", today ? { hour: "2-digit", minute: "2-digit" } : { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
};

function Mini({ label, w }: { label: string; w: UsageWindow | null }) {
  if (!w) return null;
  const expired = w.resetsAt > 0 && w.resetsAt * 1000 < Date.now();
  const pct = expired ? 0 : Math.round(w.utilization * 100);
  // 色: 70% 未満は緑、90% 未満は橙、それ以上は赤（まとめて日本語化が止まる）
  const level = pct >= WARN * 100 ? "high" : pct >= 70 ? "mid" : "low";
  return (
    <span class={`usage-mini ${level}`} title={`${label}: ${expired ? "戻りました" : `${pct}% 使った`}${w.resetsAt > 0 && !expired ? `（${time(w.resetsAt)} に戻る）` : ""}`}>
      <span class="usage-mini-main">
        <span class="usage-mini-label">{label}</span>
        <span class="usage-mini-pct">{pct}%</span>
      </span>
      <span class="usage-bar">
        <span class="usage-fill" style={{ width: `${Math.min(100, pct)}%` }} />
      </span>
      <span class="usage-mini-reset">{w.resetsAt > 0 && !expired ? `リセット ${time(w.resetsAt)}` : "リセット済み"}</span>
    </span>
  );
}

export function UsageMeter() {
  const ws = useWorkspace();
  const [u, setU] = useState<ClaudeUsage | null>(null);
  useEffect(() => {
    const load = () => api.claudeUsage().then((r) => setU(r.usage), () => {});
    load();
    const t = setInterval(() => document.hidden || load(), POLL_MS);
    const onShow = () => document.hidden || load();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [ws.threads, ws.jaStates, ws.jaBatchVersion]);
  if (!u || (!u.fiveHour && !u.sevenDay)) return null;
  return (
    <span class="usage-meter" title={`Claude の使用量（${new Date(u.at).toLocaleString("ja-JP")} に Claude を使ったときの値）`}>
      <span class="usage-meter-title">Claude の使用量</span>
      <Mini label="5時間" w={u.fiveHour} />
      <Mini label="7日" w={u.sevenDay} />
    </span>
  );
}
