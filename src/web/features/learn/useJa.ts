// 開いているファイルの日本語訳を読む。サーバーから訳が変わった知らせ（ja-changed）が来たら読み直す。
import { useEffect, useState } from "preact/hooks";
import type { JaState } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { useWorkspace } from "../workspace/context.ts";

export function useJa(path: string, enabled: boolean): JaState | null {
  const ws = useWorkspace();
  const [ja, setJa] = useState<JaState | null>(null);
  const tick = ws.jaTicks[path] ?? 0;
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    api
      .ja(ws.id, path)
      .then((j) => alive && setJa(j))
      .catch((e) => alive && setJa({ status: "error", error: e.message }));
    return () => {
      alive = false;
    };
  }, [ws.id, path, enabled, tick, ws.filesVersion]);
  useEffect(() => setJa(null), [path]);
  return enabled ? ja : null;
}
