// PDF のページを、pdf.js で描く（PdfView.tsx が、開いたときに初めて読み込む。部品が大きいため）。
// - ページごとに、絵（canvas）と、その上に透明な文字の層（textLayer）を重ねる。文字の層があるので、文字を選べる
//   （選ぶと「選んだところに質問」が出る。SelectionAsk.tsx）
// - 見えているページと、その近くだけ描く（大きい PDF でも軽く）
// - 速く出すため、はじめは全部のページを 1 ページ目の大きさとして並べ、描いたときに本当の大きさに直す
//   （全部のページの大きさを先に調べると、ページの多い PDF ではファイルのあちこちを読むので、出るまで待たされる）
// - ファイルは要る分だけ範囲で読む（全部を流して読まない。大きい PDF でも、要るページの分だけ）
// - 大きさは「幅に合わせる」か倍率。今のページ（いちばん上に見えているページ）を知らせる
// - 探す: ページごとの文字（getTextContent）をつないで探し、当たった所を文字の層の中で <mark> で色を付ける。
//   行や文字のかたまりをまたいでも当たる。いま選んでいる当たりへ移る
import { getDocument, PDFWorker, TextLayer } from "pdfjs-dist";
// worker（PDF を裏で読む）は、Vite に worker としてまとめさせる（.js になり、ふつうのスクリプトとして配れる）。
// ?url で .mjs のまま配ると、ブラウザが worker として読めないことがあった
import PdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?worker";
import type { RefObject } from "preact";
import { findInPage, piecesFor, type Hit } from "./pdf-find.ts";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";

// worker は 1 つを作って、どの PDF でも使い回す。PDF を閉じても止めない
// （getDocument に worker を渡さないと、PDF を閉じたときに worker まで止まり、次に開く PDF が出なくなる）
let shared: PDFWorker | null = null;
const worker = () => {
  // port の型は pdf.js の型の書き方の都合で null になっているが、Worker を渡すのが正しい使い方
  if (!shared || shared.destroyed) shared = new PDFWorker({ port: new PdfWorker() as unknown as null });
  return shared;
};
/** pdf.js が読みに来る付属のファイル（サーバーの routes/pdfjs.ts） */
const ASSETS = "/api/pdfjs";

type Doc = Awaited<ReturnType<typeof getDocument>["promise"]>;
type Size = { w: number; h: number };
/** 倍率。fit: 幅に合わせる、page: 1 ページがちょうど収まる */
export type Zoom = number | "fit" | "page";

type Props = {
  /** どの PDF か（読んでいた所を覚える名前） */
  id: string;
  /** 中身が変わると変わる */
  url: string;
  zoom: Zoom;
  /** 読めたら、ページの数 */
  onInfo: (pages: number) => void;
  /** 今のページ（いちばん上に見えているページ） */
  onPage: (page: number) => void;
  /** このページへ移る（n が変わるたびに移る） */
  jump: { page: number; n: number } | null;
  /** 今の倍率（「幅に合わせる」のときは、計算した倍率） */
  onScale: (scale: number) => void;
  /** ⌘（Ctrl）＋ホイール・トラックパッドのピンチで、倍率をこの値にしたい */
  onZoom: (scale: number) => void;
  /** 探す言葉と、いま選んでいる当たりの番号（0 から。全体の数で回す）。n が変わるたびに、その当たりへ移る */
  /** from: このページから先の、いちばん初めの当たりを 0 番にする（質問を押して、その場所へ移るとき） */
  find: { q: string; i: number; n: number; from?: number } | null;
  /** 当たりの数・まだ探している途中か・いま選んでいる当たり（0 から。無ければ -1） */
  onFound: (total: number, busy: boolean, cur: number) => void;
};

const NO_HITS: Hit[] = [];

/** 倍率の範囲 */
export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 4;

/** 読んでいた所（縦の割合）。タブを行き来しても戻す */
const places = new Map<string, number>();

export function PdfPages({ id, url, zoom, onInfo, onPage, jump, onScale, onZoom, find, onFound }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [sizes, setSizes] = useState<Size[]>([]);
  const [err, setErr] = useState("");
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);

  // 読み込む。ページごとの大きさ（倍率 1）を先に調べて、描く前から場所を空けておく。
  // 中身が変わって読み直すときは、新しいものを読めるまで前のものを出しておく（消すと先頭に戻ってしまう）
  const shown = useRef<ReturnType<typeof getDocument> | null>(null);
  useEffect(() => () => void shown.current?.destroy(), []);
  useEffect(() => {
    setErr("");
    const task = getDocument({
      url,
      worker: worker(),
      // 要る分だけを範囲で読む。読む単位は大きめにして、呼び出しの数を減らす
      disableStream: true,
      disableAutoFetch: true,
      rangeChunkSize: 1024 * 1024,
      cMapUrl: `${ASSETS}/cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${ASSETS}/standard_fonts/`,
      wasmUrl: `${ASSETS}/wasm/`,
      iccUrl: `${ASSETS}/iccs/`,
    });
    let alive = true;
    task.promise.then(
      async (d) => {
        // 1 ページ目の大きさで、全部のページの場所を仮に空けておく
        const v = (await d.getPage(1)).getViewport({ scale: 1 });
        if (!alive) return;
        void shown.current?.destroy();
        shown.current = task;
        setSizes((old) => (old.length === d.numPages ? old : Array.from({ length: d.numPages }, () => ({ w: v.width, h: v.height }))));
        setDoc(d);
        onInfo(d.numPages);
      },
      (e: Error) => alive && setErr(`PDF を読めませんでした: ${e.message}`),
    );
    return () => {
      alive = false;
      if (shown.current !== task) void task.destroy();
    };
  }, [url]);

  // 探す: ページごとの文字（文字の層と同じ並び）を覚えておき、つないだ中から探す
  const texts = useRef(new Map<number, string[]>());
  const [hits, setHits] = useState<Hit[]>([]);
  const busyRef = useRef(false);
  const q = find?.q.trim().toLowerCase() ?? "";
  const from = find?.from ?? 1;
  useEffect(() => {
    texts.current = new Map();
  }, [doc]);
  useEffect(() => {
    setHits([]);
    busyRef.current = !!(doc && q);
    if (!doc || !q) return onFound(0, false, -1);
    let alive = true;
    (async () => {
      const all: Hit[] = [];
      // from のページから探し始める（質問の場所へ移るとき、早く見つかるように）。出すときはページの順に並べる
      const total = doc.numPages;
      const start = Math.min(Math.max(1, from), total);
      for (let k = 0; k < total; k++) {
        const n = ((start - 1 + k) % total) + 1;
        let strs = texts.current.get(n);
        if (!strs) {
          const tc = await (await doc.getPage(n)).getTextContent();
          strs = tc.items.flatMap((it) => ("str" in it ? [it.str] : []));
          texts.current.set(n, strs);
        }
        if (!alive) return;
        all.push(...findInPage(n, strs, q));
        // 探している途中も、見つけた分を少しずつ出す
        if (k % 10 === 0 || k === total - 1) {
          busyRef.current = k < total - 1;
          setHits([...all].sort((a, b) => a.page - b.page || a.start - b.start));
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [doc, q, from]);
  // ページごとの当たり（描き直しのたびに配列が変わらないよう、当たりが変わったときだけ作る）
  const byPage = useMemo(() => {
    const m = new Map<number, Hit[]>();
    for (const h of hits) m.set(h.page, [...(m.get(h.page) ?? []), h]);
    return m;
  }, [hits]);
  // from があれば、そのページから先の初めの当たりを 0 番に数える
  //（その先に無ければ、全部探し終えてから初めの当たりへ）
  const after = find?.from ? hits.findIndex((h) => h.page >= find.from!) : 0;
  const base = after >= 0 ? after : busyRef.current ? -1 : 0;
  const curIndex = hits.length && find && base >= 0 ? (((base + find.i) % hits.length) + hits.length) % hits.length : -1;
  useEffect(() => onFound(hits.length, busyRef.current, curIndex), [hits, curIndex]);
  const curHit = curIndex >= 0 ? hits[curIndex] : undefined;
  // いま選んでいる当たりのページへ移る（まだ描いていないページなら、先にそこまで動かして描かせる。描いたら、当たりの所まで動く）
  const wentTo = useRef("");
  useEffect(() => {
    if (!curHit) return;
    // PDF を読み直しただけなら、動かさない
    const to = `${find?.n}:${curHit.page}`;
    if (wentTo.current === to) return;
    wentTo.current = to;
    const pageEl = box.current?.querySelector<HTMLElement>(`.pdf-page[data-page="${curHit.page}"]`);
    if (pageEl && !pageEl.querySelector(".textLayer")) pageEl.scrollIntoView({ block: "start" });
  }, [find?.n, curHit?.page, hits.length > 0]);

  // 「幅に合わせる」のために、欄の幅を見張る
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setWidth(el.clientWidth);
      setHeight(el.clientHeight);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const maxW = Math.max(1, ...sizes.map((s) => s.w));
  const maxH = Math.max(1, ...sizes.map((s) => s.h));
  const fitted = zoom === "fit" ? (width - 32) / maxW : zoom === "page" ? Math.min((width - 32) / maxW, (height - 32) / maxH) : zoom;
  const scale = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, fitted));
  useEffect(() => onScale(scale), [scale]);
  // 倍率を変えても、見ていた所（縦の割合）から動かない
  const ratio = useRef(places.get(id) ?? 0);
  useLayoutEffect(() => {
    const el = box.current;
    if (el && ratio.current > 0) el.scrollTop = ratio.current * el.scrollHeight;
  }, [scale, doc]);

  // ⌘（Ctrl）＋ホイール・ピンチ: 動かした量に合わせて、細かく拡大・縮小する。
  // 描き直しは重いので、動かしている間は貯めて、止まってから 1 回だけ倍率を変える
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let want: number | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      want = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, (want ?? scaleRef.current) * Math.exp(-e.deltaY * 0.004)));
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (want !== null) onZoom(Math.round(want * 100) / 100);
        want = null;
      }, 120);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      clearTimeout(timer);
      el.removeEventListener("wheel", onWheel);
    };
  }, []);

  // 今のページ: 欄の上から 3 分の 1 の所にあるページ
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onScroll = () => {
      ratio.current = el.scrollHeight ? el.scrollTop / el.scrollHeight : 0;
      places.set(id, ratio.current);
      const line = el.getBoundingClientRect().top + el.clientHeight / 3;
      let cur = 1;
      for (const p of el.querySelectorAll<HTMLElement>(".pdf-page")) {
        if (p.getBoundingClientRect().top <= line) cur = Number(p.dataset.page);
        else break;
      }
      onPage(cur);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [doc]);

  // 決めたページへ移る
  const jumped = useRef(0);
  useEffect(() => {
    if (!jump || !doc || jumped.current === jump.n) return;
    jumped.current = jump.n;
    box.current?.querySelector(`.pdf-page[data-page="${jump.page}"]`)?.scrollIntoView({ block: "start" });
  }, [jump?.n, doc]);

  return (
    <div class="pdf-pages" ref={box}>
      {err && <p class="error">{err}</p>}
      {!doc && !err && <p class="empty sub">読み込んでいます…</p>}
      {doc &&
        sizes.map((s, i) => (
          <PdfPage
            key={i}
            doc={doc}
            n={i + 1}
            size={s}
            scale={scale}
            root={box}
            hits={byPage.get(i + 1) ?? NO_HITS}
            cur={curHit?.page === i + 1 ? (byPage.get(i + 1) ?? NO_HITS).indexOf(curHit) : -1}
            focusKey={find?.n ?? 0}
            // 描いたときに分かった本当の大きさに直す（1 ページ目と違う大きさのページのため）
            onSize={(w, h) => (s.w !== w || s.h !== h) && setSizes((ss) => ss.map((x, k) => (k === i ? { w, h } : x)))}
          />
        ))}
    </div>
  );
}

/** 1 ページ。近くに来たら描く。倍率が変わったら描き直す */
type PageProps = {
  doc: Doc;
  n: number;
  size: Size;
  scale: number;
  root: RefObject<HTMLDivElement | null>;
  onSize: (w: number, h: number) => void;
  /** このページの当たり */
  hits: Hit[];
  /** その中で、いま選んでいる当たり（無ければ -1） */
  cur: number;
  /** 当たりを選び直すたびに変わる（そのときだけ、当たりの所まで動く） */
  focusKey: number;
};
function PdfPage({ doc, n, size, scale, root, onSize, hits, cur, focusKey }: PageProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  /** 描いた文字の層（span と、その文字） */
  const textLayer = useRef<{ divs: HTMLElement[]; strs: string[] } | null>(null);
  const [drawn, setDrawn] = useState(0);
  const scrolled = useRef(-1);

  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && setNear(true), { root: root.current, rootMargin: "800px 0px" });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!near) return;
    let cancelled = false;
    let task: { cancel: () => void } | null = null;
    let text: TextLayer | null = null;
    (async () => {
      const page = await doc.getPage(n);
      if (cancelled) return;
      const one = page.getViewport({ scale: 1 });
      onSize(one.width, one.height);
      const vp = page.getViewport({ scale });
      const dpr = devicePixelRatio || 1;
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(vp.width * dpr);
      canvas.height = Math.floor(vp.height * dpr);
      canvas.style.width = `${vp.width}px`;
      canvas.style.height = `${vp.height}px`;
      const r = page.render({ canvas, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
      task = r;
      await r.promise.catch(() => {});
      if (cancelled) return;
      // 文字の層（透明な文字。選べる）
      const layer = document.createElement("div");
      layer.className = "textLayer";
      text = new TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport: vp });
      await text.render().catch(() => {});
      if (cancelled) return;
      ref.current?.replaceChildren(canvas, layer);
      textLayer.current = { divs: text.textDivs, strs: text.textContentItemsStr };
      setDrawn((d) => d + 1);
    })();
    return () => {
      cancelled = true;
      task?.cancel();
      text?.cancel();
    };
  }, [near, scale, doc]);

  // 当たりに色を付ける（文字の層の span の中を、当たりの所だけ <mark> にする）。いま選んでいる当たりへ動く
  useEffect(() => {
    const tl = textLayer.current;
    if (!tl) return;
    paintHits(tl.divs, tl.strs, hits, cur);
    if (cur >= 0 && scrolled.current !== focusKey) {
      scrolled.current = focusKey;
      ref.current?.querySelector(".pdf-hit.cur")?.scrollIntoView({ block: "center" });
    }
  }, [drawn, hits, cur, focusKey]);

  return (
    <div
      ref={ref}
      class="pdf-page"
      data-page={n}
      style={`width:${size.w * scale}px;height:${size.h * scale}px;--scale-factor:${scale};--total-scale-factor:${scale}`}
    />
  );
}

/** 文字の層の span（divs）に、当たりの色を付け直す（当たりの所だけ <mark>。cur はいま選んでいる当たり） */
function paintHits(divs: HTMLElement[], strs: string[], hits: Hit[], cur: number) {
  const pieces = piecesFor(strs, hits);
  divs.forEach((d, i) => {
    const ps = pieces[i];
    if (!ps) {
      if (d.childElementCount) d.textContent = strs[i] ?? "";
      return;
    }
    d.replaceChildren(
      ...ps.map((p) => {
        if (p.mark < 0) return p.text;
        const m = document.createElement("mark");
        m.className = p.mark === cur ? "pdf-hit cur" : "pdf-hit";
        m.textContent = p.text;
        return m;
      }),
    );
  });
}
