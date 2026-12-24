// 差分で、変わっていない所をたたむ（「変更だけ」）。コード・「Git」・変換の差分で使う。
// たたんだ所は帯にし、押すと開く（長ければ 20 行ずつも）。計算は lib/fold.ts
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { foldSpans, type Span } from "../../lib/fold.ts";

const STEP = 20;

export type Folding = {
  /** たたんでいる行か */
  hidden: (n: number) => boolean;
  /** その行から始まる、たたんだ範囲 */
  at: (n: number) => Span | undefined;
  open: (s: Span) => void;
};

/**
 * keep: たたまない範囲。reveal: 移ってきた行・検索の当たりなど、一度見せたら、そのあともたたまない範囲。
 * 開いた所は、「変更だけ」を押し直すか、resetKey が変わると忘れる
 */
export function useFold(on: boolean, total: number, keep: Span[], reveal: Span[] = [], resetKey = ""): Folding {
  const [, redraw] = useState(0);
  const opened = useRef({ key: "", spans: [] as Span[] });
  const key = `${on}|${resetKey}`;
  if (opened.current.key !== key) opened.current = { key, spans: [] };
  const spans = opened.current.spans;
  for (const r of reveal) if (on && !spans.some((s) => s.start <= r.start && s.end >= r.end)) spans.push(r);

  const starts = new Map<number, Span>();
  const hidden = new Set<number>();
  if (on)
    for (const s of foldSpans(total, [...keep, ...spans])) {
      starts.set(s.start, s);
      for (let n = s.start; n <= s.end; n++) hidden.add(n);
    }
  return { hidden: (n) => hidden.has(n), at: (n) => starts.get(n), open: (s) => (spans.push(s), redraw((x) => x + 1)) };
}

export function FoldBar({ span, total, heading, onOpen }: { span: Span; total: number; heading?: string; onOpen: (s: Span) => void }) {
  const count = span.end - span.start + 1;
  const long = count > STEP * 2;
  return (
    <div class="fold-bar">
      <button class="link" title="たたんだ所を開く" onClick={() => onOpen(span)}>
        ⋯ 変わっていない {count} 行
      </button>
      {long && span.start > 1 && (
        <button class="link" title={`上の続きを ${STEP} 行だけ開く`} onClick={() => onOpen({ start: span.start, end: span.start + STEP - 1 })}>
          ↓ {STEP} 行
        </button>
      )}
      {long && span.end < total && (
        <button class="link" title={`下の手前を ${STEP} 行だけ開く`} onClick={() => onOpen({ start: span.end - STEP + 1, end: span.end })}>
          ↑ {STEP} 行
        </button>
      )}
      {heading && span.end < total && <span class="fold-title">{heading}</span>}
    </div>
  );
}

/** 「変更だけ」のボタン。切り替えても、見ていた行が同じ高さに残るようにする（行には data-row か data-line が付いている） */
export function FoldToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const held = useRef<{ n: number; top: number } | null>(null);
  const rows = () => [...(button.current?.closest(".main")?.querySelectorAll<HTMLElement>("[data-row], .line[data-line]") ?? [])];
  const num = (el: HTMLElement) => Number(el.dataset.row ?? el.dataset.line);
  useLayoutEffect(() => {
    const h = held.current;
    held.current = null;
    if (!h) return;
    const list = rows();
    const el = list.find((x) => num(x) >= h.n) ?? list.at(-1);
    const box = button.current?.closest(".main");
    if (el && box) box.scrollTop += el.getBoundingClientRect().top - h.top;
  }, [on]);
  return (
    <button
      ref={button}
      class="toggle"
      aria-pressed={on}
      title="変わっていない所をたたんで、変わった所とその前後だけを出す。もう一度押すと全部出す。ほかの差分の画面と同じ設定"
      onClick={() => {
        const box = button.current?.closest(".main");
        const edge = button.current?.closest(".code-head")?.getBoundingClientRect().bottom ?? 0;
        const el = rows().find((x) => x.getBoundingClientRect().bottom > edge + 1);
        held.current = el && box && box.scrollTop > 0 ? { n: num(el), top: el.getBoundingClientRect().top } : null;
        onChange(!on);
      }}
    >
      変更だけ
    </button>
  );
}
