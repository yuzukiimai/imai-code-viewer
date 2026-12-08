// ファイルの見出しの「目次」。ファイルの中の関数・クラス（メソッドも）・見出し・キーを並べ、押すとその行へ。
// 中身は帯「このファイル」と同じもの（FileSummary）から作る。12 個より多いときは絞り込みの欄を出す（Enter でいちばん上へ）。
import { useEffect, useRef, useState } from "preact/hooks";
import type { FileSummary } from "../../../shared/types.ts";
import { useWorkspace } from "../workspace/context.ts";

type Item = { label: string; kind: string; line: number; depth: number };

const KIND_SHORT: Record<string, string> = { interface: "IF", 列挙型: "列挙", 名前空間: "名前空間" };

function itemsOf(sum: FileSummary): Item[] {
  if (sum.kind === "plain") return (sum.outline ?? []).map((o) => ({ label: o.label, kind: "", line: o.line, depth: o.depth }));
  const out: Item[] = [];
  for (const d of sum.decls ?? []) {
    out.push({ label: d.name, kind: d.kind, line: d.line, depth: 0 });
    for (const m of d.members ?? []) out.push({ label: m.name, kind: m.kind, line: m.line, depth: 1 });
  }
  return out;
}

export function OutlineMenu({ path, sum }: { path: string; sum: FileSummary | null }) {
  const ws = useWorkspace();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setOpen(false);
    setQ("");
  }, [path]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !boxRef.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("mousedown", onDown);
    addEventListener("keydown", onKey);
    return () => {
      removeEventListener("mousedown", onDown);
      removeEventListener("keydown", onKey);
    };
  }, [open]);

  const items = sum ? itemsOf(sum) : [];
  // 目次が空でもボタンは出し、押したら「無い」と知らせる
  if (!sum) return null;
  const s = q.trim().toLowerCase();
  const shown = s ? items.filter((it) => it.label.toLowerCase().includes(s)) : items;
  const go = (line: number) => {
    setOpen(false);
    ws.openFile(path, { start: line, end: line });
  };

  return (
    <div class="related-menu" ref={boxRef}>
      <button
        class="link"
        aria-expanded={open}
        title="ファイルの中の関数・クラス・見出しの一覧"
        onClick={() => (items.length ? setOpen(!open) : ws.nav.say("このファイルには目次に出せるもの（関数や見出し）がありません"))}
      >
        目次
      </button>
      {open && (
        <div class="related-pop outline-pop">
          <h3>目次（{items.length}）</h3>
          {items.length > 12 && (
            <input
              class="outline-filter"
              placeholder="絞り込み"
              spellcheck={false}
              autoFocus
              value={q}
              onInput={(e) => setQ(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.isComposing && shown[0]) {
                  e.preventDefault();
                  go(shown[0].line);
                }
              }}
            />
          )}
          {!shown.length && <p class="sub">見つかりません</p>}
          <ul class="related-list">
            {shown.map((it) => (
              <li key={`${it.line}-${it.label}`}>
                <button class="related-item outline-item" style={{ paddingLeft: `${12 + it.depth * 14}px` }} onClick={() => go(it.line)}>
                  {it.kind && <span class="okind">{KIND_SHORT[it.kind] ?? it.kind}</span>}
                  <span class="oname">{it.label}</span>
                  <kbd>{it.line}</kbd>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
