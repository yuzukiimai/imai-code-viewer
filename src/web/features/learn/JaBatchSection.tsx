// フォルダのトップの「まとめて日本語化」。訳の無いファイル（古いファイル・変更のあるファイル）を、1 つずつ順に Claude に訳させる。
// Claude の使用量（5 時間・7 日間の枠）を出し、どちらかが 90% 以上になったら止まる。止まったあとは、残りから続けられる。
import { useEffect, useState } from "preact/hooks";
import type { JaBatchMode, JaBatchState, JaGrain, UsageWindow } from "../../../shared/types.ts";
import { GRAIN_LABEL, useJaGrain } from "../viewer/preferences.ts";
import { api } from "../../api/client.ts";
import { useWorkspace } from "../workspace/context.ts";
import { ModelSelect, useJobModel } from "./ModelSelect.tsx";

const MODE_LABEL: Record<JaBatchMode, { name: string; desc: string }> = {
  changed: { name: "変更のあるファイル", desc: "比べる元から変わったファイルのうち、訳が無いか古いもの" },
  missing: { name: "訳の無いファイル", desc: "コード・テスト・設定のファイルで、訳がまだ無いもの（文書は除く）" },
  stale: { name: "訳の古いファイル", desc: "訳を作ったあとに中身が変わったもの" },
};
const STATUS_LABEL: Record<JaBatchState["status"], string> = {
  idle: "まだ動かしていません",
  running: "訳しています",
  stopping: "今のファイルが終わったら止めます",
  stopped: "止まっています",
  paused: "使用量が多いので止まっています",
  done: "終わりました",
};

const time = (sec: number) => new Date(sec * 1000).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

function UsageBar({ label, w, limit }: { label: string; w: UsageWindow | null; limit: number }) {
  if (!w) return null;
  const expired = w.resetsAt > 0 && w.resetsAt * 1000 < Date.now();
  const pct = expired ? 0 : Math.round(w.utilization * 100);
  return (
    <div class="usage-row">
      <span class="usage-label">{label}</span>
      <span class="usage-bar">
        <span class={`usage-fill ${pct >= limit * 100 ? "over" : ""}`} style={{ width: `${Math.min(100, pct)}%` }} />
      </span>
      <span class="usage-pct">{expired ? "戻りました" : `${pct}%`}</span>
      {w.resetsAt > 0 && !expired && <small class="sub">{time(w.resetsAt)} に戻る</small>}
    </div>
  );
}

export function JaBatchSection() {
  const ws = useWorkspace();
  const [st, setSt] = useState<JaBatchState | null>(null);
  const [mode, setMode] = useState<JaBatchMode | null>(null);
  const [model, setModel] = useJobModel();
  const [grain, setGrain] = useJaGrain();
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .jaBatch(ws.id)
      .then((s) => (setSt(s), setError("")))
      .catch((e) => setError(e.message));
  }, [ws.id, ws.jaBatchVersion, ws.filesVersion, ws.jaStates]);

  if (!st) return <p class="sub">{error || "読んでいます…"}</p>;
  const cur = mode && st.modes.includes(mode) ? mode : st.modes.includes(st.mode) ? st.mode : st.modes[0]!;
  const running = st.status === "running" || st.status === "stopping";
  const act = (fn: () => Promise<JaBatchState>) => {
    setError("");
    fn()
      .then(setSt)
      .catch((e) => setError(e.message));
  };
  const skipped = Object.entries(st.skipped);
  const failed = Object.entries(st.failed).filter(([, n]) => n >= 2);

  return (
    <section class="learn-section ja-batch">
      <p class="sub">
        日本語訳の無いファイルを、1 つずつ順に Claude に訳させます。ファイルが 1 つ終わるごとに Claude の使用量を見て、どちらかの枠が {Math.round(st.limit * 100)}%
        以上になったら止まります。止まったあとは、残りから続けられます。
      </p>

      <h4>Claude の使用量</h4>
      {st.usage ? (
        <div class="usage">
          <UsageBar label="5 時間の枠" w={st.usage.fiveHour} limit={st.limit} />
          <UsageBar label="7 日間の枠" w={st.usage.sevenDay} limit={st.limit} />
          <small class="sub">{new Date(st.usage.at).toLocaleString("ja-JP")} に Claude を使ったときの値</small>
        </div>
      ) : (
        <p class="sub">まだ分かりません（Claude を一度使うと出ます）</p>
      )}

      <h4>訳すもの</h4>
      <div class="ja-batch-modes">
        {st.modes.map((m) => (
          <label key={m} class={cur === m ? "on" : ""}>
            <input type="radio" name="ja-batch-mode" checked={cur === m} disabled={running} onChange={() => setMode(m)} />
            <span>
              {MODE_LABEL[m].name} <strong>{st.counts[m] ?? 0}</strong> 件
              <small class="sub"> {MODE_LABEL[m].desc}</small>
            </span>
          </label>
        ))}
      </div>
      <div class="learn-form">
        <label>
          細かさ{" "}
          <select value={grain} disabled={running} onChange={(e) => setGrain(e.currentTarget.value as JaGrain)}>
            {(Object.keys(GRAIN_LABEL) as JaGrain[]).map((g) => (
              <option key={g} value={g}>
                {GRAIN_LABEL[g]}
              </option>
            ))}
          </select>
        </label>
        <ModelSelect value={model} onChange={setModel} />
        {running ? (
          <button disabled={st.status === "stopping"} onClick={() => act(() => api.stopJaBatch(ws.id))}>
            止める
          </button>
        ) : (
          <button class="primary" disabled={!(st.counts[cur] ?? 0)} onClick={() => act(() => api.startJaBatch(ws.id, cur, model, grain))}>
            {st.mode === cur && (st.status === "stopped" || st.status === "paused") ? "続きから訳す" : "訳し始める"}
          </button>
        )}
      </div>
      {error && <p class="error">{error}</p>}

      <div class={`ja-batch-status ${st.status}`}>
        <strong>{STATUS_LABEL[st.status]}</strong>
        {st.status !== "idle" && (
          <span class="sub">
            {" "}
            · この回で {st.done} ファイルを{st.mode === "stale" ? "訳し直し" : "日本語化"}
            {st.errors ? `・${st.errors} ファイルは失敗` : ""}
            {st.mode === cur ? ` · 残り ${st.remaining} 件` : ""}
          </span>
        )}
        {st.current && (
          <div>
            いま:{" "}
            <button class="link" onClick={() => ws.openFile(st.current!)}>
              <code>{st.current}</code>
            </button>
          </div>
        )}
        {!running && st.reason && <div class="sub">{st.reason}</div>}
        {st.lastError && <div class="error">最後の失敗: {st.lastError}</div>}
        {st.status === "paused" && st.resetsAt && <div class="sub">{time(st.resetsAt)} ごろに枠が戻ります</div>}
        {!running && st.next && <div class="sub">次に訳すもの: <code>{st.next}</code></div>}
      </div>

      {(skipped.length > 0 || failed.length > 0) && (
        <details class="ja-batch-skipped">
          <summary class="sub">
            訳さなかったファイル {skipped.length + failed.length} 件
          </summary>
          <ul>
            {skipped.map(([p, why]) => (
              <li key={p}>
                <code>{p}</code> <small class="sub">{why}</small>
              </li>
            ))}
            {failed.map(([p]) => (
              <li key={p}>
                <code>{p}</code> <small class="sub">2 回失敗した（ファイルを開いて「日本語」から作れます）</small>
              </li>
            ))}
          </ul>
          {!running && (
            <button class="link" onClick={() => act(() => api.resetJaBatch(ws.id))}>
              この記録を消して、もう一度試せるようにする
            </button>
          )}
        </details>
      )}
    </section>
  );
}
