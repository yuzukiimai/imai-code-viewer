// 画面の段落・見出し・表の行などへの質問。地図の画面・全体への質問の画面・変更の画面で使う。
// - 画面の箱に data-pq-page（home・changes・map）と data-pq-ref（どの画面か）を付けておくと、その中の段落が対象になる
// - 段落にマウスを置くと左に「+」（SelectionAsk が出す）。押すか、文字を選んで「選んだところに質問」で、その段落の下に質問の欄を開く
// - 質問は、その部分の目印（タグと文の頭。sec）で覚える。描き直すたびに同じ目印の部分を探し、その下に出す。見つからなければ画面の上にまとめる
// 画面の部品（Preact）の外から、段落のすぐ後ろに入れ物を差し込み、そこへ別に描く。描き直しで入れ物がずれたら、置き直す
import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Thread, ThreadPage } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { focusCard } from "../../lib/focus-card.ts";
import { useWorkspace, WorkspaceContext, type WorkspaceCtx } from "../workspace/context.ts";
import { QuestionForm } from "./QuestionForm.tsx";
import { ThreadView } from "./ThreadView.tsx";

/** 段落などを選んだ知らせ（SelectionAsk から）。detail: { el: 段落, draft: 入れておく文 } */
export const PAGE_ASK_EVENT = "icv-page-ask";

export const PQ_ROOT = "[data-pq-page]";
const SEL = "h1,h2,h3,h4,h5,p,li,tr,pre,blockquote,summary,dt,dd";
// 質問のカード・入力欄・図・ボタンの中は対象にしない
const SKIP = ".pq-holder,.pq-row,.pq-top,.thread,.note,form,textarea,input,select,svg,.zoomfig,.ask-about-form,.home-tabs,.segmented,.review-box,.review-places";
const BOX = "div,section,details,table,ul,ol,dl";

const norm = (t: string) => t.replace(/\s+/g, " ").trim();
/** 入れ物（質問のカード）を除いた文 */
function textOf(el: Element): string {
  const c = el.cloneNode(true) as Element;
  c.querySelectorAll(".pq-holder,.pq-row").forEach((x) => x.remove());
  return norm(c.textContent ?? "");
}
export const pqKey = (el: Element) => `${el.tagName.toLowerCase()}:${textOf(el).slice(0, 200)}`;

/** node を含む、質問できるいちばん内側の部分（入力欄や質問のカードの中なら null） */
export function pqBlockOf(root: Element, node: Node | null): HTMLElement | null {
  let el: Element | null = node?.nodeType === 1 ? (node as Element) : (node?.parentElement ?? null);
  let box: HTMLElement | null = null;
  for (; el && el !== root && root.contains(el); el = el.parentElement) {
    if (el.matches(SKIP)) return null;
    if (el.matches(SEL)) return el as HTMLElement;
    if (!box && el.matches(BOX)) box = el as HTMLElement;
  }
  return box && textOf(box) ? box : null;
}

/** Claude に渡す、その部分の中身。表の行なら表の見出し、summary なら中身ごと、見出しなら節ごと */
function infoOf(el: Element): { label: string; text: string } {
  const text = textOf(el);
  let ctx = text;
  if (el.tagName === "TR") {
    const head = el.closest("table")?.querySelector("thead");
    if (head) ctx = `表の見出し: ${norm(head.textContent ?? "")}\n${text}`;
  } else if (el.tagName === "SUMMARY" && el.parentElement) ctx = textOf(el.parentElement);
  else if (/^H[1-5]$/.test(el.tagName)) {
    const sec = el.closest("section");
    if (sec) ctx = textOf(sec);
  }
  return { label: text.length > 60 ? `${text.slice(0, 60)}…` : text, text: ctx.slice(0, 8000) };
}

/** file: 「変更」の、変わったファイルの行への質問なら、そのファイル（Claude にそのファイルの差分だけを渡す） */
type Asking = { root: HTMLElement; key: string; nth: number; label: string; text: string; draft: string; file?: string };
const pageOf = (root: HTMLElement) => root.dataset.pqPage as ThreadPage;
const refOf = (root: HTMLElement) => root.dataset.pqRef ?? "";
const blocksIn = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(`${SEL},${BOX}`)].filter((el) => pqBlockOf(root, el) === el);

/** 段落の下に出すもの: 付いている質問と、質問の欄 */
function Holder({ threads, asking, onClose }: { threads: Thread[]; asking: Asking | null; onClose: () => void }) {
  const ws = useWorkspace();
  return (
    <>
      {threads.map((t) => (
        <ThreadView key={t.id} thread={t} />
      ))}
      {asking && (
        <div class="ask-about-form">
          <small class="sub">{asking.key ? `「${asking.label}」に質問` : "この画面全体に質問"}</small>
          <QuestionForm
            models={ws.models}
            autoFocus
            initialText={asking.draft}
            onCancel={onClose}
            onSubmit={async (q, p) => {
              const t = await api.ask(ws.id, {
                question: q,
                page: pageOf(asking.root),
                ref: refOf(asking.root),
                sec: asking.key || undefined,
                secLabel: asking.key ? asking.label : "画面全体",
                secText: asking.text,
                file: asking.file,
                model: p.model,
                length: p.length,
              });
              onClose();
              focusCard(t.id);
            }}
          />
        </div>
      )}
    </>
  );
}

/** 画面の上に出すもの: 画面全体への質問（地図の画面だけ）と、付いていた場所が見つからない質問 */
function Top({ root, threads, lost, asking, ask, onClose }: { root: HTMLElement; threads: Thread[]; lost: Thread[]; asking: Asking | null; ask: () => void; onClose: () => void }) {
  return (
    <>
      <Holder threads={threads} asking={asking} onClose={onClose} />
      {pageOf(root) === "map" && !asking && (
        <button class="link pq-open" onClick={ask}>
          ＋ この画面全体に質問
        </button>
      )}
      {lost.length > 0 && (
        <div class="pq-lost">
          <small class="sub">画面の中身が変わって、付いていた場所が見つからない質問（{lost.length} 件）</small>
          {lost.map((t) => (
            <ThreadView key={t.id} thread={t} />
          ))}
        </div>
      )}
    </>
  );
}

/** 入れ物を、段落のすぐ後ろ（表の行なら次の行、箇条書きなら中の最後）に置く */
function holderFor(el: HTMLElement, old: HTMLElement | undefined): { outer: HTMLElement; inner: HTMLElement } {
  if (el.tagName === "TR") {
    let tr = old?.classList.contains("pq-row") ? old : undefined;
    if (!tr) {
      tr = document.createElement("tr");
      tr.className = "pq-row";
      tr.append(document.createElement("td"));
    }
    const td = tr.firstElementChild as HTMLTableCellElement;
    td.colSpan = [...el.children].reduce((a, c) => a + ((c as HTMLTableCellElement).colSpan || 1), 0);
    if (!td.firstElementChild) td.append(Object.assign(document.createElement("div"), { className: "pq-holder" }));
    if (el.nextElementSibling !== tr) el.after(tr);
    return { outer: tr, inner: td.firstElementChild as HTMLElement };
  }
  const div = old && !old.classList.contains("pq-row") ? old : Object.assign(document.createElement("div"), { className: "pq-holder" });
  if (el.tagName === "LI") {
    if (div.parentElement !== el || el.lastElementChild !== div) el.append(div);
  } else if (el.nextElementSibling !== div) el.after(div);
  return { outer: div, inner: div };
}

export function PageQuestions() {
  const ws = useWorkspace();
  const [asking, setAsking] = useState<Asking | null>(null);
  const state = useRef({ ws, asking });
  state.current = { ws, asking };
  /** 置いた入れ物（画面の箱 → 目印 → 入れ物） */
  const placed = useRef(new Map<HTMLElement, Map<string, { outer: HTMLElement; inner: HTMLElement }>>());

  // SelectionAsk からの知らせ: その段落に質問の欄を開く
  useEffect(() => {
    const on = (e: Event) => {
      const { el, draft } = (e as CustomEvent<{ el: HTMLElement; draft: string }>).detail;
      const root = el.closest<HTMLElement>(PQ_ROOT);
      if (!root) return;
      const key = pqKey(el);
      const nth = blocksIn(root).filter((x) => pqKey(x) === key).indexOf(el);
      setAsking({ root, key, nth: Math.max(0, nth), draft, file: el.closest<HTMLElement>("[data-chg-path]")?.dataset.chgPath, ...infoOf(el) });
      // たたまれた中なら開く
      for (let d = el.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
    };
    addEventListener(PAGE_ASK_EVENT, on);
    return () => removeEventListener(PAGE_ASK_EVENT, on);
  }, []);

  // 置く。質問・欄が変わったときと、画面が描き直されたとき
  useEffect(() => {
    let frame = 0;
    const place = () => {
      frame = 0;
      const { ws: w, asking: a } = state.current;
      const close = () => setAsking(null);
      const roots = [...document.querySelectorAll<HTMLElement>(PQ_ROOT)];
      for (const [root, m] of placed.current) {
        if (roots.includes(root)) continue;
        for (const h of m.values()) render(null, h.inner);
        placed.current.delete(root);
      }
      for (const root of roots) {
        const page = pageOf(root);
        const ref = refOf(root);
        const mine = w.threads.filter((t) => t.page === page && (t.ref ?? "") === ref);
        const withSec = mine.filter((t) => t.sec);
        const ask = a?.root === root ? a : null;
        const want = new Set([...withSec.map((t) => t.sec!), ...(ask?.key ? [ask.key] : [])]);
        const found = new Map<string, HTMLElement[]>();
        if (want.size)
          for (const el of blocksIn(root)) {
            const k = pqKey(el);
            if (want.has(k)) (found.get(k) ?? found.set(k, []).get(k)!).push(el);
          }
        // 目印ごとに置く（欄は、押した所。同じ文の部分がいくつもあれば何番目か）
        const groups = new Map<HTMLElement, { key: string; threads: Thread[]; asking: Asking | null }>();
        const lost: Thread[] = [];
        for (const t of withSec) {
          const el = found.get(t.sec!)?.[0];
          if (!el) {
            lost.push(t);
            continue;
          }
          (groups.get(el) ?? groups.set(el, { key: t.sec!, threads: [], asking: null }).get(el)!).threads.push(t);
        }
        if (ask?.key) {
          const list = found.get(ask.key) ?? [];
          const el = list[ask.nth] ?? list[0];
          if (el) (groups.get(el) ?? groups.set(el, { key: `${ask.key}#${ask.nth}`, threads: [], asking: null }).get(el)!).asking = ask;
        }
        const m = placed.current.get(root) ?? placed.current.set(root, new Map()).get(root)!;
        const keep = new Set<string>();
        const ctx = (child: preact.ComponentChild) => <WorkspaceContext.Provider value={w as WorkspaceCtx}>{child}</WorkspaceContext.Provider>;
        for (const [el, g] of groups) {
          const id = `${g.key}@${g.threads[0]?.id ?? "ask"}`;
          keep.add(id);
          const h = holderFor(el, m.get(id)?.outer);
          m.set(id, h);
          render(ctx(<Holder threads={g.threads} asking={g.asking} onClose={close} />), h.inner);
        }
        // 上: 画面全体への質問（sec の無い、地図の画面の質問）と、見つからない質問
        const top = page === "map" ? mine.filter((t) => !t.sec) : [];
        const topAsk = ask && !ask.key ? ask : null;
        if (top.length || lost.length || topAsk || page === "map") {
          keep.add("__top");
          let h = m.get("__top");
          if (!h) {
            const div = Object.assign(document.createElement("div"), { className: "pq-top pq-holder" });
            h = { outer: div, inner: div };
            m.set("__top", h);
          }
          if (root.firstElementChild !== h.outer) root.prepend(h.outer);
          const openTop = () => setAsking({ root, key: "", nth: 0, label: "", text: norm(root.textContent ?? "").slice(0, 4000), draft: "" });
          render(ctx(<Top root={root} threads={top} lost={lost} asking={topAsk} ask={openTop} onClose={close} />), h.inner);
        }
        for (const [id, h] of m) {
          if (keep.has(id)) continue;
          render(null, h.inner);
          h.outer.remove();
          m.delete(id);
        }
      }
    };
    const soon = () => (frame ||= requestAnimationFrame(place));
    soon();
    // 画面が描き直されたら置き直す（入れ物の中の変化は見ない）
    const mo = new MutationObserver((list) => {
      if (list.some((r) => !(r.target as Element).closest?.(".pq-holder,.pq-row"))) soon();
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [ws.threads, asking, ws.models, ws.live]);

  // 欄を開いたら、そこへ
  useEffect(() => {
    if (!asking) return;
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(".pq-holder .ask-about-form textarea")?.focus());
  }, [asking]);

  return null;
}
