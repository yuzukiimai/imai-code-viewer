// 「未解決・解決済み・すべて」で絞るボタン。件数も出す。質問の一覧とメモの一覧で使う。選んだものはブラウザが覚える。
import { useStored } from "../lib/stored.ts";

export type ResolvedFilterValue = "open" | "resolved" | "all";

const LABELS: Record<ResolvedFilterValue, string> = { open: "未解決", resolved: "解決済み", all: "すべて" };

export const useResolvedFilter = (key: string) =>
  useStored<ResolvedFilterValue>(key, (raw) => (raw === "resolved" || raw === "all" ? raw : "open"));

export const matchResolved = (f: ResolvedFilterValue, item: { resolved?: string | boolean }) =>
  f === "all" || (f === "resolved" ? !!item.resolved : !item.resolved);

export function ResolvedFilter<T extends { resolved?: string | boolean }>({
  value,
  items,
  onChange,
}: {
  value: ResolvedFilterValue;
  items: T[];
  onChange: (v: ResolvedFilterValue) => void;
}) {
  return (
    <div class="segmented">
      {(Object.keys(LABELS) as ResolvedFilterValue[]).map((f) => (
        <button key={f} aria-pressed={value === f} onClick={() => onChange(f)}>
          {LABELS[f]} <small>{items.filter((t) => matchResolved(f, t)).length}</small>
        </button>
      ))}
    </div>
  );
}
