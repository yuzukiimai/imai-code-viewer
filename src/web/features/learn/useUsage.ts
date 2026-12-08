// このリポジトリでの使われ方（組み込み・ライブラリの関数と、早見表の書き方）を読む。
// 全部のファイルを調べるので、要る画面を開いたときだけ読む。ファイルが変わったら読み直す（同じものは覚えておく）
import { useEffect, useState } from "preact/hooks";
import type { UsageResult } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { useWorkspace } from "../workspace/context.ts";

const cache = new Map<string, Promise<UsageResult | null>>();

export function useUsage(): UsageResult | null | undefined {
  const ws = useWorkspace();
  const key = `${ws.id}:${ws.filesVersion}`;
  const [v, setV] = useState<{ key: string; r: UsageResult | null } | null>(null);
  useEffect(() => {
    let p = cache.get(key);
    if (!p) {
      for (const k of cache.keys()) if (k.startsWith(`${ws.id}:`)) cache.delete(k);
      p = api.usage(ws.id).catch(() => null);
      cache.set(key, p);
    }
    let live = true;
    p.then((r) => live && setV({ key, r }));
    return () => {
      live = false;
    };
  }, [key]);
  // undefined: 読み込み中。null: 読めなかった
  return v?.key === key ? v.r : v ? v.r : undefined;
}
