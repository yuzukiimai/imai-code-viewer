// 見出しの「テストへ」「本体へ」。相手が 1 つならすぐ開き、いくつもあれば選ぶメニューを出す。
import { useEffect, useRef, useState } from "preact/hooks";
import { useWorkspace } from "../workspace/context.ts";

export function PairMenu({ pair, label }: { pair: string[]; label: string }) {
  const ws = useWorkspace();
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !boxRef.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("mousedown", onDown);
    addEventListener("keydown", onKey);
    return () => (removeEventListener("mousedown", onDown), removeEventListener("keydown", onKey));
  }, [open]);
  if (pair.length === 1)
    return (
      <button class="toggle" title={pair[0]} onClick={() => ws.openFile(pair[0]!)}>
        {label}
      </button>
    );
  return (
    <div class="related-menu" ref={boxRef}>
      <button class="toggle" aria-expanded={open} onClick={() => setOpen(!open)} title={pair.join("\n")}>
        {label} ▾
      </button>
      {open && (
        <div class="related-pop">
          {pair.map((p) => (
            <button key={p} class="related-item mono" onClick={() => (setOpen(false), ws.openFile(p))}>
              {p}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
