// .md のファイルを、整えた形（プレビュー）で出す。
// - かたまり（見出し・段落・リスト・表・コードブロックなど）にマウスを置くと左に「+」が出る。
//   押すと、そのかたまりの元の行に質問やメモを書ける。質問とメモはそのかたまりの下に出る
// - 元の行に付くので、「コード」に切り替えたときは、その行の下に同じものが出る
// - リストの項目・表の行・コードブロックの行にマウスを置くと、「+」がその横に出て、そこだけに質問できる。
//   リストの項目への質問とメモは、その項目の中（下の入れ子のリストの手前）に出す。表・コードブロックは全体の下
import type { ReviewThread } from "../../../shared/types.ts";
import { ReviewThreadView } from "../changes/ReviewThreadView.tsx";
import { useReviewByLine } from "../changes/useFileDiff.ts";
import { Fragment, type ComponentChildren } from "preact";
import { createPortal } from "preact/compat";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { api } from "../../api/client.ts";
import { parseMarkdown, type Block, type ListItem } from "../../lib/markdown/parse.ts";
import { renderBlock } from "../../lib/markdown/render.ts";
import { groupByPlace } from "../annotations/group.ts";
import { LineComposer, type ComposerMode } from "../annotations/LineComposer.tsx";
import { LineItemsView } from "../annotations/LineItemsView.tsx";
import { useWorkspace } from "../workspace/context.ts";
import { useRichContent } from "./useRichContent.ts";

type Range = { start: number; end: number };
/** マウスを置いている、リストの項目・表の行（data-l の付いたもの） */
type Unit = Range & { block: number; top: number; title: string };

/** リストの項目に置くものの、置く場所の番号（かたまりの番号と分けるため、項目の最初の行に足す） */
const LI_KEY = 1_000_000;

/** start〜end 行がすっぽり入る、いちばん内側のリストの項目 */
function itemAt(b: Block, start: number, end: number): ListItem | null {
  if (b.type !== "list") return null;
  for (const it of b.items) {
    if (it.start <= start && end <= it.end) {
      for (const c of it.children) {
        const inner = itemAt(c, start, end);
        if (inner) return inner;
      }
      return it;
    }
  }
  return null;
}

/** data-l="3" か "3-5" を範囲にする */
const unitRange = (el: Element): Range => {
  const [s, e] = (el.getAttribute("data-l") ?? "").split("-").map(Number);
  return { start: s!, end: e ?? s! };
};

type Props = {
  path: string;
  text: string;
  selected: Range | null;
  /** 入力欄を開いている範囲 */
  composing: Range | null;
  /** 入力欄に、はじめから入れておくもの（右クリックのメニュー・選んだところに質問から開いたとき） */
  composeInit?: { mode: ComposerMode; text?: string; n: number } | null;
  onCompose: (r: Range | null) => void;
};

export function MarkdownPreview({ path, text, selected, composing, composeInit, onCompose }: Props) {
  const ws = useWorkspace();
  const ref = useRef<HTMLDivElement>(null);
  const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";

  const blocks = useMemo(() => {
    const opts = { dir, slugs: new Map<string, number>(), isFile: (p: string) => ws.fileSet.has(p), isDir: (p: string) => ws.dirSet.has(p), imageUrl: (p: string) => api.rawUrl(ws.id, p) };
    return parseMarkdown(text).map((b) => ({ ...b, html: renderBlock(b, opts) }));
  }, [text, dir, ws.fileSet, ws.dirSet, ws.id]);

  /** その行が入る、かたまりの番号（かたまりの間の空行は、前のかたまりに入れる） */
  const blockOf = (line: number) => {
    let idx = 0;
    blocks.forEach((b, i) => {
      if (b.start <= line) idx = i;
    });
    return idx;
  };

  /** 置く場所: 範囲がリストの 1 つの項目に入るなら、その項目。ほかは、かたまり（リスト全体を選んだときも） */
  const placeOf = (end: number, start: number) => {
    const i = blockOf(end);
    const b = blocks[i];
    if (!b || (start <= b.start && b.end <= end)) return i;
    const it = itemAt(b, start, end);
    return it ? LI_KEY + it.start : i;
  };

  const { byPlace } = useMemo(
    () => groupByPlace(path, ws.threads, ws.notes, placeOf),
    [ws.threads, ws.notes, path, blocks],
  );

  // PR/MR の行へのコメントも、その行のかたまりの下に出す（行の分からないものはコードの表示の上に出る）
  const { byLine: reviewByLine } = useReviewByLine(path);
  const reviewsByBlock = useMemo(() => {
    const m = new Map<number, ReviewThread[]>();
    for (const [line, ts] of reviewByLine) m.set(blockOf(line), [...(m.get(blockOf(line)) ?? []), ...ts]);
    return m;
  }, [reviewByLine, blocks]);

  const onClick = useRichContent(ref, [blocks]);
  const [unit, setUnit] = useState<Unit | null>(null);

  const onOver = (e: MouseEvent) => {
    const t = e.target as Element;
    if (t.closest(".md-block > .add")) return;
    if (t.closest(".li-slot")) return setUnit(null);
    const blockEl = t.closest<HTMLElement>(".md-block");
    let u = t.closest("[data-l]");
    // コードブロックの空の行は、外側（リストの項目など）にする
    if (u?.matches(".cl") && !u.textContent?.trim()) u = u.parentElement?.closest("[data-l]") ?? null;
    if (!blockEl || !u || !blockEl.contains(u)) return setUnit(null);
    const r = unitRange(u);
    const top = u.getBoundingClientRect().top - blockEl.getBoundingClientRect().top;
    const block = Number(blockEl.dataset.block);
    if (unit && unit.block === block && unit.start === r.start && unit.end === r.end && unit.top === top) return;
    setUnit({ ...r, block, top, title: u.tagName === "TR" ? "表のこの行" : u.tagName === "LI" ? "この項目" : "この行" });
  };

  // 範囲が、リスト・表の中の一部（項目・行）なら、そこだけ色を付ける
  const inner = (b: Range & { type: string }, r: Range | null) => !!r && (b.type === "list" || b.type === "table" || b.type === "code") && (r.start > b.start || r.end < b.end);
  useEffect(() => {
    const r = composing ?? selected;
    for (const el of ref.current?.querySelectorAll("[data-l]") ?? []) {
      const u = unitRange(el);
      el.classList.toggle("sel", !!r && r.start > 0 && r.start <= u.start && u.end <= r.end && inner(blocks[blockOf(u.start)]!, r));
    }
  }, [composing?.start, composing?.end, selected?.start, selected?.end, blocks]);

  // 選んだ行のかたまりへ移動する
  useEffect(() => {
    if (!selected || !blocks.length) return;
    ref.current?.querySelector(`[data-block="${blockOf(selected.start)}"]`)?.scrollIntoView({ block: "center" });
  }, [selected?.start, blocks]);

  const overlaps = (b: Range, r: Range | null) => !!r && r.start > 0 && b.start <= r.end && b.end >= r.start;
  const composingPlace = composing ? placeOf(composing.end, composing.start) : -1;

  // リストの項目に置くものの入れ物を、その項目の中（入れ子のリストの手前）に作る。中身は createPortal で描く
  const liKeys = [...byPlace.keys(), composingPlace].filter((k) => k >= LI_KEY).sort((a, b) => a - b).join(",");
  const [slots, setSlots] = useState<Map<number, HTMLElement>>(new Map());
  useLayoutEffect(() => {
    const m = new Map<number, HTMLElement>();
    for (const k of liKeys ? liKeys.split(",").map(Number) : []) {
      const li = [...(ref.current?.querySelectorAll(`li[data-l^="${k - LI_KEY}-"]`) ?? [])].find((el) => !el.closest(".li-slot"));
      if (!li) continue;
      let slot = [...li.children].find((c) => c.classList.contains("li-slot")) as HTMLElement | undefined;
      if (!slot) {
        slot = document.createElement("div");
        slot.className = "li-slot";
        li.insertBefore(slot, [...li.children].find((c) => c.tagName === "UL" || c.tagName === "OL") ?? null);
      }
      m.set(k, slot);
    }
    // 使わなくなった入れ物は消す
    for (const el of ref.current?.querySelectorAll(".li-slot") ?? []) if (![...m.values()].includes(el as HTMLElement)) el.remove();
    setSlots((old) => (old.size === m.size && [...m].every(([k, v]) => old.get(k) === v) ? old : m));
  }, [liKeys, blocks]);

  const composer =
    composing &&
    <LineComposer
      md
      key={composeInit?.n ?? 0}
      path={path}
      range={composing}
      initialMode={composeInit?.mode}
      initialText={composeInit?.text}
      onDone={() => onCompose(null)}
    />;
  /** リストの項目の中に描く */
  const inItem = (k: number, c: ComponentChildren) => {
    const el = slots.get(k);
    return el ? createPortal(<>{c}</>, el) : null;
  };
  /** 項目の入れ物がまだ無いときは、かたまりの下に出す */
  const fallback = (i: number) => [...byPlace.keys(), composingPlace].filter((k) => k >= LI_KEY && !slots.has(k) && blockOf(k - LI_KEY) === i);

  if (!blocks.length) return <div class="pane-empty">中身がありません</div>;

  return (
    <div class="md-preview md" ref={ref} onClick={onClick} onMouseOver={onOver} onMouseLeave={() => setUnit(null)}>
      {blocks.map((b, i) => {
        const u = unit?.block === i ? unit : null;
        const r = u ?? b;
        const sel = overlaps(b, composing ?? selected) && !inner(b, composing ?? selected);
        return (
        <Fragment key={`${i}-${b.start}`}>
          <div data-block={i} data-start={b.start} data-end={b.end} class={`md-block ${sel ? "sel" : ""}`}>
            <button
              class={`add${u ? " unit" : ""}`}
              style={u ? { top: `${u.top}px` } : undefined}
              title={`${u ? u.title : "この部分"}（${r.start === r.end ? `${r.start}行目` : `${r.start}〜${r.end}行目`}）に質問・メモ`}
              onClick={() => {
                onCompose({ start: r.start, end: r.end });
              }}
            >
              +
            </button>
            <div class="md-block-body" dangerouslySetInnerHTML={{ __html: b.html }} />
          </div>
          {composingPlace === i && composer}
          {reviewsByBlock.get(i)?.map((t) => (
            <ReviewThreadView key={t.id} thread={t} />
          ))}
          <LineItemsView items={byPlace.get(i)} />
          {fallback(i).map((k) => (
            <Fragment key={k}>
              {composingPlace === k && composer}
              <LineItemsView items={byPlace.get(k)} />
            </Fragment>
          ))}
        </Fragment>
        );
      })}
      {[...slots].map(([k]) => (
        <Fragment key={k}>
          {inItem(k, <>{composingPlace === k && composer}<LineItemsView items={byPlace.get(k)} /></>)}
        </Fragment>
      ))}
      <p class="md-how sub">
        かたまり（段落・見出し・リスト・表・コードブロック）やリストの項目・表の行・コードの行にマウスを置くと左に出る <b>+</b> か、文字を選ぶと出る「選んだところに質問」で質問できます。日本語訳を見るときは、上の「コード」で切り替えてください。ファイル全体への質問は「学ぶ ▾」からでき、上に出ます。
      </p>
    </div>
  );
}
