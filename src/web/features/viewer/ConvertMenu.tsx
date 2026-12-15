// ファイルの見出しの「変換 ▾」。TypeScript を JavaScript に・難しい書き方をやさしい書き方に。結果は右のペインのタブに出す（ConvertView）。
import { useEffect, useRef, useState } from "preact/hooks";
import { convertKey, convertKindsFor } from "../../../shared/convert.ts";
import type { ConvertKind } from "../../../shared/types.ts";
import { OPEN_KEY_BESIDE_EVENT } from "../workspace/panes.ts";

const ITEMS: Record<ConvertKind, { label: string; sub: string }> = {
  js: { label: "JavaScript にする", sub: "型を消して、ふつうの JavaScript で読む（AI は使わない。すぐ出る）" },
  easy: { label: "やさしい書き方にする", sub: "?? ?. 三項演算子・分割代入などを、if や代入の基礎の文法で（Claude が書き直す。ルールは md）" },
};

export function ConvertMenu({ path }: { path: string }) {
  const kinds = convertKindsFor(path);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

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

  if (!kinds.length) return null;
  const go = (kind: ConvertKind) => {
    setOpen(false);
    dispatchEvent(new CustomEvent(OPEN_KEY_BESIDE_EVENT, { detail: `map:${convertKey(kind, path)}` }));
  };
  return (
    <div class="related-menu" ref={boxRef}>
      <button class="link" aria-expanded={open} onClick={() => setOpen(!open)} title="このファイルを書き直して、右に並べて読む">
        変換 ▾
      </button>
      {open && (
        <div class="related-pop learn-pop">
          {kinds.map((k) => (
            <button key={k} class="related-item" onClick={() => go(k)}>
              <span>{ITEMS[k].label}</span>
              <small class="sub">{ITEMS[k].sub}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
