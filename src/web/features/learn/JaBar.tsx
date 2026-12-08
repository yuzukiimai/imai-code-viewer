// 日本語訳の操作の帯。作る（細かさとモデルを選ぶ）・作っている途中・古い印・作り直す・消す。
// 作り直している間・失敗したときも、前の訳を出したままにする（サーバーが前の訳を返す）。
import { useState } from "preact/hooks";
import type { JaGrain, JaState } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { ConfirmButton } from "../../components/ConfirmButton.tsx";
import { GRAIN_LABEL, useJaGrain } from "../viewer/preferences.ts";
import { useWorkspace } from "../workspace/context.ts";
import { ModelSelect, useJobModel } from "./ModelSelect.tsx";

export function JaBar({ path, ja }: { path: string; ja: JaState | null }) {
  const ws = useWorkspace();
  const [model, setModel] = useJobModel();
  const [grain, setGrain] = useJaGrain();
  const [error, setError] = useState("");
  const start = () => {
    setError("");
    api.startJa(ws.id, path, grain, model).catch((e) => setError(e.message));
  };

  if (!ja) return <div class="ja-bar sub">日本語訳を読み込み中…</div>;
  const hasBlocks = !!ja.blocks?.length;
  if (ja.status === "pending") {
    return (
      <div class="ja-bar">
        <span class="spinner" /> 日本語訳を作っています…（{GRAIN_LABEL[ja.grain ?? "fine"]}・{ja.model}
        {ja.progress ? `・${ja.progress}` : ""}）。できたら自動で表示します
        {hasBlocks && <span class="sub">（それまでは前の訳を出しています）</span>}
      </div>
    );
  }
  const made: JaGrain = ja.grain ?? "normal";
  const controls = (label: string) => (
    <>
      <select value={grain} onChange={(e) => setGrain(e.currentTarget.value as JaGrain)} title="訳の細かさ">
        {(Object.keys(GRAIN_LABEL) as JaGrain[]).map((g) => (
          <option key={g} value={g}>
            {GRAIN_LABEL[g]}
          </option>
        ))}
      </select>
      <ModelSelect value={model} onChange={setModel} />
      <button class={ja.status === "done" ? "" : "primary"} onClick={start}>
        {label}
      </button>
    </>
  );
  return (
    <div class={`ja-bar ${ja.stale ? "stale" : ""}`}>
      {ja.status === "none" && (
        <span>
          このファイルの日本語訳はまだありません。<small class="sub">数十秒〜数分でできます</small>
        </span>
      )}
      {ja.error && (
        <span class="error">
          日本語訳を作れませんでした: {ja.error}
          {hasBlocks ? "（前の訳を出しています）" : ""}
        </span>
      )}
      {ja.status === "done" &&
        !ja.error &&
        (ja.stale ? (
          <span>⚠ ファイルが変わっています。訳がずれているかもしれません。</span>
        ) : made !== grain ? (
          <span>
            この訳は「{GRAIN_LABEL[made]}」で作ってあります。「{GRAIN_LABEL[grain]}」にするには作り直してください。
          </span>
        ) : (
          <span class="sub">
            日本語訳（{GRAIN_LABEL[made]}・{ja.model}・{ja.at ? ja.at.slice(0, 10) : ""}）。説明の欄にマウスを置くと、対応する行が光ります。
          </span>
        ))}
      {error && <span class="error">{error}</span>}
      <span class="spacer" />
      {controls(ja.status === "none" ? "日本語訳を作る" : "作り直す")}
      {hasBlocks && <ConfirmButton label="訳を消す" onConfirm={() => api.removeJa(ws.id, path).catch((e) => setError(e.message))} />}
    </div>
  );
}
