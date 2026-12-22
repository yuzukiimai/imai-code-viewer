// 「選んだところに質問」。画面の文字をマウスで選ぶと、そばにボタンを出す。
// 押すと、選んだ文を「…」で囲んで、選んだ場所に合った質問欄に入れて開く。
// - コード: 選んだ行の範囲の質問。差分の消した行（赤い行）は、すぐ後の行への質問にし、そう書き添える
// - PDF: 選んだ文とそのページを、右の質問の欄に入れる（PdfView.tsx）
// - Markdown のプレビュー: 選んだかたまりの元の行
// - ファイルの上（パス・帯）: ファイル全体への質問
// - 質問のカード（答えの中など）: そのスレッドの返信欄（解決済みなら未解決に戻す）
// - レビューの指摘: その指摘への質問欄
// - メモ・ツアーの案内: その行への質問。「メモ「…」について。」のように、どこについてかを添える
// - 用語・まとめなど「質問」ボタンのある部分: その部分への質問欄
// - 地図・全体への質問・変更の画面（data-pq-page の中）の段落など: その段落の下の質問欄（PageQuestions）
// また、回答・メモ・レビューの指摘・ツアーの案内・ファイルのパスと、地図などの画面の段落にマウスを置くと、左に「+」を出す。
// 押すと、その段落を選んで「選んだところに質問」を押したのと同じになる
import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../../api/client.ts";
import { handOffAsk } from "../../lib/handoff.ts";
import { useWorkspace, type WorkspaceCtx } from "../workspace/context.ts";
import { PAGE_ASK_EVENT, PQ_ROOT, pqBlockOf } from "./PageQuestions.tsx";
import { PDF_ASK_EVENT } from "../viewer/PdfView.tsx";

/** 画面の一部への質問（AskAbout）の欄を、文を入れて開く知らせ。ボタンの要素に送る */
export const ASK_ABOUT_EVENT = "icv-ask-about";

type Action = () => void | Promise<void>;
const elOf = (n: Node | null) => (n?.nodeType === 1 ? (n as Element) : (n?.parentElement ?? null));
const short = (s: string, n = 60) => s.replace(/\s+/g, " ").trim().slice(0, n);

/** カードの返信欄に文を入れて、入力したことにする（入力欄は onInput で文を持つ） */
function fillReply(id: string, q: string, tries = 20) {
  const ta = document.querySelector<HTMLTextAreaElement>(`.thread[data-card="${CSS.escape(id)}"] textarea`);
  if (!ta) {
    if (tries > 0) requestAnimationFrame(() => fillReply(id, q, tries - 1));
    return;
  }
  fillText(ta, q);
}

function fillText(ta: HTMLTextAreaElement, q: string) {
  ta.value = q;
  ta.dispatchEvent(new Event("input", { bubbles: true }));
  ta.focus();
  ta.setSelectionRange(q.length, q.length);
}

function actionFor(ws: WorkspaceCtx, ends: (Node | null)[], q: string): Action | null {
  const near = (css: string) => ends.map((n) => elOf(n)?.closest<HTMLElement>(css)).find(Boolean) ?? null;
  const ask = (path: string, start: number, end: number, text: string) => () => {
    handOffAsk({ path, start, end, text });
    if (start > 0) ws.openFile(path, { start, end });
    else ws.openFile(path);
  };

  // 質問のカード: 返信欄へ
  const card = near(".thread[data-card]");
  if (card) {
    const t = ws.threads.find((x) => x.id === card.dataset.card);
    if (!t || t.status === "pending") return null;
    return async () => {
      if (t.resolved) await api.resolve(ws.id, t.id, false).catch((e) => ws.nav.say((e as Error).message));
      fillReply(t.id, q);
    };
  }
  // メモのカード: そのメモの行へ
  const nc = near(".note[data-card]");
  if (nc) {
    const n = ws.notes.find((x) => x.id === nc.dataset.card);
    if (!n) return null;
    return ask(n.path, n.startLine, n.endLine, `メモ「${short(n.text)}」について。${q}`);
  }
  // レビューの指摘: その指摘の下の質問欄へ（開いていれば、その欄に入れる）
  const rc = near(".thread.review[data-review]");
  if (rc) {
    const box = rc.closest(".review-box");
    return () => {
      const btn = box?.querySelector(".ask-about");
      if (btn) return void btn.dispatchEvent(new CustomEvent(ASK_ABOUT_EVENT, { detail: q }));
      const ta = box?.querySelector<HTMLTextAreaElement>(".ask-about-form textarea");
      if (ta) fillText(ta, ta.value ? `${ta.value}\n${q}` : q);
    };
  }
  // ツアーの案内: 今の手順の行へ
  if (near(".tour-player")) {
    const play = ws.tourPlay;
    const tour = play && ws.tours.find((x) => x.id === play.id);
    const step = play && tour?.steps?.[play.step];
    if (!tour || !step) return null;
    return ask(step.path, step.startLine, step.endLine, `ツアー「${tour.title ?? tour.topic}」の「${step.title}」の説明について。${q}`);
  }
  // PDF の文字: 選んだ文とページを、その PDF の質問の欄へ
  const pdfPage = near(".pdf-page[data-page]");
  const pdf = pdfPage?.closest<HTMLElement>(".pdf-wrap[data-pdf]");
  if (pdfPage && pdf) {
    const detail = { path: pdf.dataset.pdf!, page: Number(pdfPage.dataset.page), text: q };
    return () => void dispatchEvent(new CustomEvent(PDF_ASK_EVENT, { detail }));
  }
  // 地図・全体への質問・変更の画面の段落など: その部分の下に質問の欄を開く（PageQuestions）
  const pq = pageBlock(ends[0] ?? null);
  if (pq) return () => void dispatchEvent(new CustomEvent(PAGE_ASK_EVENT, { detail: { el: pq, draft: q } }));
  // 「質問」ボタンのある、画面の一部（用語・まとめ・早見表など）
  for (const n of ends) {
    let el = elOf(n);
    for (let i = 0; el && i < 5 && !el.matches(".main, .side, .code"); i++, el = el.parentElement) {
      const btn = el.querySelector<HTMLElement>(":scope > .ask-about, :scope > * > .ask-about");
      if (btn) return () => void btn.dispatchEvent(new CustomEvent(ASK_ABOUT_EVENT, { detail: q }));
    }
  }

  const code = near(".code[data-path]");
  const path = code?.dataset.path;
  if (!code || !path) return null;
  // Markdown のプレビュー: 選んだかたまりの元の行
  const blocks = ends.map((n) => elOf(n)?.closest<HTMLElement>(".md-block[data-start]")).filter((b): b is HTMLElement => !!b);
  if (blocks.length) {
    const s = Math.min(...blocks.map((b) => Number(b.dataset.start)));
    const e = Math.max(...blocks.map((b) => Number(b.dataset.end)));
    return ask(path, s, e, q);
  }
  // コード: 選んだ行。消した行は、すぐ後（無ければすぐ前）の行にする
  let old = false;
  const lineOf = (n: Node | null) => {
    // 左右に分けた差分の左側（変わる前の行）
    const left = elOf(n)?.closest<HTMLElement>(".split-old[data-near]");
    if (left) {
      if (left.dataset.del) old = true;
      return Number(left.dataset.near);
    }
    const row = elOf(n)?.closest<HTMLElement>(".line");
    if (!row || row.closest(".inline-block")) return 0;
    if (row.dataset.line) return Number(row.dataset.line);
    old = true;
    let x: Element | null = row;
    while (x && !(x as HTMLElement).dataset?.line) x = x.nextElementSibling;
    if (x) return Number((x as HTMLElement).dataset.line);
    x = row;
    while (x && !(x as HTMLElement).dataset?.line) x = x.previousElementSibling;
    return x ? Number((x as HTMLElement).dataset.line) : 0;
  };
  const ns = ends.map(lineOf).filter((n) => n > 0);
  if (ns.length) return ask(path, Math.min(...ns), Math.max(...ns), old ? `（差分で消した、変わる前の行）${q}` : q);
  // ファイルの上（パス・日本語訳の帯など）: ファイル全体へ
  if (near(".code-head, .ja-bar") && !near(".inline-block, form")) return ask(path, 0, 0, q);
  return null;
}

/** 「+」を出す箱と、その中の段落 */
const CARD_IN = ".thread[data-card] .msg .md, .thread[data-card] .msg-text, .note[data-card] .md, .thread.review .msg .md, .review-snippet, .tour-body, .code-path";
const CARD_BLK = "p, li, pre, blockquote, h1, h2, h3, h4, h5, h6, tr, dt, dd";
function cardBlockOf(target: Element | null): HTMLElement | null {
  const box = target?.closest?.<HTMLElement>(CARD_IN);
  if (!box || box.closest("form")) return null;
  const b = target!.closest<HTMLElement>(CARD_BLK);
  return b && box.contains(b) ? b : box;
}
/** 地図などの画面（data-pq-page の中）の、質問できる部分 */
function pageBlock(n: Node | null): HTMLElement | null {
  const root = elOf(n)?.closest<HTMLElement>(PQ_ROOT);
  return root ? pqBlockOf(root, n) : null;
}
const quote = (t: string) => `「${t.length > 300 ? `${t.slice(0, 300)}…` : t}」\n`;

type Plus = { el: HTMLElement; x: number; y: number; act: Action };

export function SelectionAsk() {
  const ws = useWorkspace();
  const wsRef = useRef(ws);
  wsRef.current = ws;
  const [btn, setBtn] = useState<{ x: number; y: number; act: Action } | null>(null);
  const [plus, setPlus] = useState<Plus | null>(null);
  const plusRef = useRef<Plus | null>(null);
  plusRef.current = plus;

  // 段落の左の「+」
  useEffect(() => {
    const over = (ev: MouseEvent) => {
      const target = ev.target as Element | null;
      if (target?.closest?.(".card-add")) return;
      const cur = plusRef.current;
      const b = cardBlockOf(target);
      if (b && b === cur?.el) return;
      // 「+」へ向かって左へ動かしている間（今の段落の高さで、段落より左）は動かさない
      if (cur?.el.isConnected) {
        const r = cur.el.getBoundingClientRect();
        if (ev.clientX < r.left && ev.clientX > r.left - 32 && ev.clientY >= r.top - 4 && ev.clientY <= r.bottom + 4) return;
      }
      const text = b?.textContent?.replace(/\s+/g, " ").trim();
      let act = b && text ? actionFor(wsRef.current, [b, b], quote(text)) : null;
      // 地図などの画面の段落: その下に、空の質問の欄を開く
      if (!b) {
        const pb = pageBlock(target);
        if (pb && pb !== cur?.el) {
          const r = pb.getBoundingClientRect();
          return setPlus({ el: pb, x: Math.max(2, r.left - 24), y: r.top, act: () => void dispatchEvent(new CustomEvent(PAGE_ASK_EVENT, { detail: { el: pb, draft: "" } })) });
        }
        if (pb) return;
      }
      if (!b || !act) return setPlus(null);
      const r = b.getBoundingClientRect();
      setPlus({ el: b, x: Math.max(2, r.left - 24), y: r.top, act });
    };
    const hide = () => setPlus(null);
    addEventListener("mouseover", over);
    addEventListener("scroll", hide, true);
    return () => {
      removeEventListener("mouseover", over);
      removeEventListener("scroll", hide, true);
    };
  }, []);

  useEffect(() => {
    const up = (ev: MouseEvent) =>
      setTimeout(() => {
        const sel = getSelection();
        const text = sel?.toString().trim();
        const target = ev.target as Element | null;
        if (!sel || !text || !sel.rangeCount || target?.closest?.("textarea, input, .line-menu, .hover-pop, .sel-ask, .palette")) return setBtn(null);
        const act = actionFor(wsRef.current, [sel.anchorNode, sel.focusNode], quote(text));
        setBtn(act ? { x: Math.min(ev.clientX + 8, innerWidth - 160), y: ev.clientY + 12, act } : null);
      }, 0);
    const down = (ev: MouseEvent) => !(ev.target as Element)?.closest?.(".sel-ask") && setBtn(null);
    const key = (ev: KeyboardEvent) => ev.key === "Escape" && setBtn(null);
    addEventListener("mouseup", up);
    addEventListener("mousedown", down);
    addEventListener("keydown", key);
    return () => {
      removeEventListener("mouseup", up);
      removeEventListener("mousedown", down);
      removeEventListener("keydown", key);
    };
  }, []);

  return (
    <>
      {plus && (
        <button
          class="card-add"
          title="ここについて質問"
          style={{ left: `${plus.x}px`, top: `${plus.y}px` }}
          onClick={() => {
            setPlus(null);
            void plus.act();
          }}
        >
          +
        </button>
      )}
      {btn && (
    <button
      class="sel-ask primary"
      style={{ left: `${btn.x}px`, top: `${btn.y}px` }}
      // 押しても、選んだ文字が消えないように
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        setBtn(null);
        void btn.act();
        getSelection()?.removeAllRanges();
      }}
    >
      選んだところに質問
    </button>
      )}
    </>
  );
}
