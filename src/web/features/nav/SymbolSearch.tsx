// 関数・クラス・型などの名前で探して開く（⌘K / Ctrl+K）。ブラウザが ⌘T を使うので ⌘K にした。
// TS・JS は言語サーバーで、ほかの言語は文字の検索で探す。↑↓ で選び、Enter で開く。
// - 開いたときに、選んでいる文字か、最後にクリックした名前を入れておく
// - 空白で区切った言葉は、順不同で全部当たるものにする（一番長い言葉で探し、残りで絞る）
// - 探している途中に Enter を押したら、結果が出たところで 1 つ目を開く
import { PaletteFoot, PaletteSwitch, type PaletteMode } from "../files/PaletteSwitch.tsx";
import { useEffect, useRef, useState } from "preact/hooks";
import type { SymbolResult } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { seedText } from "../../lib/handoff.ts";
import { FileIcon } from "../files/FileIcon.tsx";
import { useWorkspace } from "../workspace/context.ts";

const DEBOUNCE_MS = 200;

export function SymbolSearch({ onClose, initial, onSwitch }: { onClose: () => void; initial?: string; onSwitch: (m: PaletteMode, text: string) => void }) {
  const ws = useWorkspace();
  const [q, setQ] = useState(() => initial ?? seedText());
  const [res, setRes] = useState<(SymbolResult & { q: string }) | null>(null);
  const openFirst = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = (res?.symbols ?? []).filter((h) => {
    const hay = `${h.name} ${h.container ?? ""} ${h.path}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });

  const fetchNow = (text: string, alive: () => boolean) => {
    const key = text.trim().split(/\s+/).sort((a, b) => b.length - a.length)[0] ?? "";
    setBusy(true);
    api
      .symbols(ws.id, key)
      .then((r) => alive() && (setRes({ ...r, q: text }), setError("")))
      .catch((e) => alive() && setError(e.message))
      .finally(() => alive() && setBusy(false));
  };
  useEffect(() => {
    setIndex(0);
    if (!q.trim()) {
      setRes(null);
      return;
    }
    let alive = true;
    const t = setTimeout(() => fetchNow(q, () => alive), DEBOUNCE_MS);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, ws.id]);
  // Enter を押したあとに結果が出たら、1 つ目を開く
  useEffect(() => {
    if (openFirst.current && res?.q === q && !busy) {
      openFirst.current = false;
      open(0);
    }
  }, [res, busy]);
  useEffect(() => {
    listRef.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index]);

  const open = (i: number) => {
    const h = hits[i];
    if (!h) return;
    ws.openFile(h.path, { start: h.line, end: h.line });
    onClose();
  };

  return (
    <div class="overlay" onClick={onClose}>
      <div class="quick-open" onClick={(e) => e.stopPropagation()}>
        <PaletteSwitch mode="sym" text={q} onSwitch={onSwitch} />
        <input
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          value={q}
          placeholder="関数・クラス・型などの名前（例: applySummary、Repository）"
          onInput={(e) => setQ(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setIndex((i) => Math.min(i + 1, hits.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setIndex((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter") {
              if (res?.q === q && !busy) open(index);
              else if (q.trim()) openFirst.current = true;
            }
            else if (e.key === "Escape") onClose();
          }}
        />
        <ul ref={listRef}>
          {!q.trim() && <li class="empty">関数・クラス・型などの名前を打ってください。空白で区切ると、全部の言葉に当たるものだけにします（例: user service）</li>}
          {hits.map((h, i) => (
            <li key={`${h.path}:${h.line}:${h.name}`}>
              <button class={i === index ? "current" : ""} onMouseEnter={() => setIndex(i)} onClick={() => open(i)}>
                <FileIcon path={h.path} />
                <span class="qo-name">
                  <b>{h.name}</b>
                </span>
                <span class="badge">{h.kind}</span>
                {h.container && <small class="sub">{h.container}</small>}
                <span class="qo-dir">
                  {h.path}:{h.line}
                </span>
              </button>
            </li>
          ))}
          {error && <li class="empty error">{error}</li>}
          {!error && q.trim() && !busy && res && !hits.length && <li class="empty">見つかりません</li>}
          {busy && !hits.length && (
            <li class="empty">
              <span class="spinner" /> 探しています（初めては、言語サーバーの準備に少しかかります）
            </li>
          )}
        </ul>
        {res?.by.includes("text") && <p class="qo-note">一部の言語は、言語サーバーが無いため文字の検索で探しています。</p>}
        <PaletteFoot />
      </div>
    </div>
  );
}
