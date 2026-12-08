// 上の帯の「自動で日本語化」ボタン。まとめて日本語化が動いているあいだは、様子（N 件済み）を出す。
// 押すと、トップの「まとめて日本語化」を開く。
import { useEffect, useState } from "preact/hooks";
import type { JaBatchState } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { navigate } from "../../app/route.ts";
import { useWorkspace } from "../workspace/context.ts";

/** トップの出すもの（ProjectHome の section）を切り替える知らせ */
export const HOME_SECTION_EVENT = "icv-home-section";

export function JaBatchButton() {
  const ws = useWorkspace();
  const [st, setSt] = useState<JaBatchState | null>(null);
  useEffect(() => {
    api.jaBatch(ws.id).then(setSt).catch(() => {});
  }, [ws.id, ws.jaBatchVersion]);
  const busy = st?.status === "running" || st?.status === "stopping";
  const changedOnly = !!st && st.modes.length === 1 && st.modes[0] === "changed";
  return (
    <button
      class={`link ${busy ? "on" : ""}`}
      title={
        changedOnly
          ? "変わったファイルのうち、日本語訳が無い・古いものを、順に日本語化する"
          : "日本語訳が無いファイル・訳が古いファイルを、Claude の使用量が 90% になるまで順に日本語化する"
      }
      onClick={() => {
        localStorage.setItem("icv.homeSection", "jaBatch");
        navigate({ page: "project", id: ws.id, file: null, lines: null });
        window.dispatchEvent(new CustomEvent(HOME_SECTION_EVENT, { detail: "jaBatch" }));
      }}
    >
      {busy ? `${st!.mode === "stale" ? "訳し直しています" : "日本語化しています"}（${st!.done} 件済み）` : "自動で日本語化"}
    </button>
  );
}
