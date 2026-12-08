// ファイル名で探して開く（⌘P / Ctrl+P）。打った文字が順番どおりに入っているファイルを、点数の高い順に出す。
// ↑↓ で選び、Enter で開く。Esc か外を押すと閉じる。
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { fuzzySearch } from "../../lib/fuzzy.ts";
import { useWorkspace } from "../workspace/context.ts";
import { FileIcon } from "./FileIcon.tsx";
import { PaletteFoot, PaletteSwitch, type PaletteMode } from "./PaletteSwitch.tsx";

function Highlighted({ text, positions }: { text: string; positions: number[] }) {
  const set = new Set(positions);
  return (
    <>
      {[...text].map((ch, i) => (set.has(i) ? <b key={i}>{ch}</b> : ch))}
    </>
  );
}

export function QuickOpen({ onClose, initial = "", onSwitch }: { onClose: () => void; initial?: string; onSwitch: (m: PaletteMode, text: string) => void }) {
  const ws = useWorkspace();
  const [q, setQ] = useState(initial);
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const hits = useMemo(() => (q.trim() ? fuzzySearch(q, ws.files) : []), [q, ws.files]);

  useEffect(() => setIndex(0), [q]);
  useEffect(() => {
    listRef.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index]);

  const open = (path: string | undefined) => {
    if (!path) return;
    ws.openFile(path);
    onClose();
  };

  return (
    <div class="overlay" onClick={onClose}>
      <div class="quick-open" onClick={(e) => e.stopPropagation()}>
        <PaletteSwitch mode="file" text={q} onSwitch={onSwitch} />
        <input
          autoFocus
          value={q}
          placeholder="ファイル名（例: schema、handler glossary）"
          onInput={(e) => setQ(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setIndex((i) => Math.min(i + 1, hits.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setIndex((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter") {
              open(hits[index]?.path);
            } else if (e.key === "Escape") {
              onClose();
            }
          }}
        />
        <ul ref={listRef}>
          {hits.map((h, i) => {
            const cut = h.path.lastIndexOf("/") + 1;
            return (
              <li key={h.path}>
                <button class={i === index ? "current" : ""} onMouseEnter={() => setIndex(i)} onClick={() => open(h.path)}>
                  <FileIcon path={h.path} />
                  <span class="qo-name">
                    <Highlighted text={h.path.slice(cut)} positions={h.positions.filter((p) => p >= cut).map((p) => p - cut)} />
                  </span>
                  <span class="qo-dir">
                    <Highlighted text={h.path.slice(0, cut)} positions={h.positions.filter((p) => p < cut)} />
                  </span>
                </button>
              </li>
            );
          })}
          {!q.trim() && <li class="empty">ファイル名の一部を打ってください。飛び飛びでも当たります（例: cvw → CodeView.tsx）。空白で区切ると、言葉ごとに順不同で当てます</li>}
          {q.trim() && !hits.length && <li class="empty">見つかりません</li>}
        </ul>
        <PaletteFoot />
      </div>
    </div>
  );
}
