// ファイル内検索の帯（⌘F / Ctrl+F）。Enter で次、Shift+Enter で前、Esc で閉じる。
// 当たった所を探すのと色を付けるのは CodeView がする（ここは入力と移動のボタンだけ）。
import { useEffect, useRef } from "preact/hooks";
import type { SearchQuery } from "../../../shared/types.ts";

type Props = {
  query: SearchQuery;
  onChange: (q: SearchQuery) => void;
  count: number;
  index: number;
  error: string;
  /** 何度目に開いたか。開き直したときに、入力欄を選び直す */
  focusKey: number;
  onMove: (step: 1 | -1) => void;
  onClose: () => void;
};

export function FindBar({ query, onChange, count, index, error, focusKey, onMove, onClose }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, [focusKey]);

  const toggle = (k: "caseSensitive" | "wholeWord" | "regex", label: string, title: string) => (
    <button type="button" class="toggle" aria-pressed={!!query[k]} title={title} onClick={() => onChange({ ...query, [k]: !query[k] })}>
      {label}
    </button>
  );

  return (
    <div class="find-bar" role="search">
      <input
        ref={ref}
        value={query.q}
        placeholder="ファイル内を検索"
        onInput={(e) => onChange({ ...query, q: e.currentTarget.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onMove(e.shiftKey ? -1 : 1);
          } else if (e.key === "Escape") onClose();
        }}
      />
      {toggle("caseSensitive", "Aa", "大文字と小文字を区別する")}
      {toggle("wholeWord", "ab", "単語全体で探す")}
      {toggle("regex", ".*", "正規表現")}
      <span class={`find-count ${error ? "error" : ""}`}>{error || (query.q ? (count ? `${index + 1} / ${count}` : "見つかりません") : "")}</span>
      <button class="link" title="前へ（Shift+Enter）" disabled={!count} onClick={() => onMove(-1)}>
        ↑
      </button>
      <button class="link" title="次へ（Enter）" disabled={!count} onClick={() => onMove(1)}>
        ↓
      </button>
      <button class="link" title="閉じる（Esc）" onClick={onClose}>
        ✕
      </button>
    </div>
  );
}
