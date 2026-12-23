// PDF のファイルを開いたとき。左に PDF（pdf.js で描く。PdfPages.tsx）、右に質問の欄。
// - 文字を選べる。選ぶと「選んだところに質問」が出て、押すと右の欄に、選んだ文とそのページが入る（SelectionAsk.tsx → PDF_ASK_EVENT）
// - 質問は、PDF 全体か、ページを決めて送る。Claude は Read で PDF を読む（Claude Code の Read は PDF を読める）
// - この PDF への質問は、右の欄に新しい順に並ぶ（左の「質問」タブにも出る）
// - 帯: ページ（今のページ / 全部。番号を入れると移る）・倍率（−・＋・幅に合わせる）・ブラウザの PDF ビューアで開く
// - 探す: 🔍 か ⌘F（Ctrl+F）で探す欄を出す。Enter・⌘G で次、⇧Enter・⇧⌘G で前、Esc で閉じる
// - pdf.js は大きいので、PDF を開いたときに初めて読み込む
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../../api/client.ts";
import { focusCard } from "../../lib/focus-card.ts";
import { useStored } from "../../lib/stored.ts";
import { QuestionForm } from "../threads/QuestionForm.tsx";
import { ThreadView } from "../threads/ThreadView.tsx";
import { useWorkspace } from "../workspace/context.ts";
import { useFileVersion } from "../workspace/useFileVersion.ts";
import { usePane } from "../workspace/pane-context.ts";
import type { Zoom } from "./PdfPages.tsx";

/** 倍率の範囲（PdfPages.tsx の ZOOM_MIN・ZOOM_MAX と同じ。PdfPages は遅れて読むので、ここにも書く） */
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 4;
/** −・＋で変える幅（10%） */
const ZOOM_STEP = 0.1;

/**
 * 数の欄（ページ・倍率）。ブラウザの数の欄の動き（矢印のとき何を知らせるか）に頼らず、自分で決める:
 * - ↑↓キー: すぐ step だけ変えて効かせる
 * - ▲▼・打ったとき: 少し待って（打ち終わるのを待って）から効かせる。Enter・欄を離れたときはすぐ
 */
function NumBox({ value, min, max, step, title, cls, onCommit }: { value: number; min: number; max: number; step: number; title: string; cls: string; onCommit: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => setText(String(value)), [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const commit = (s: string) => {
    clearTimeout(timer.current);
    const n = Number(s);
    if (s.trim() !== "" && Number.isFinite(n)) onCommit(Math.max(min, Math.min(max, n)));
  };
  return (
    <input
      class={cls}
      type="number"
      min={min}
      max={max}
      step={step}
      value={text}
      title={title}
      onKeyDown={(e) => {
        if (e.key === "Enter") return commit(e.currentTarget.value);
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        const base = Number(e.currentTarget.value) || value;
        const next = Math.max(min, Math.min(max, base + (e.key === "ArrowUp" ? step : -step)));
        setText(String(next));
        commit(String(next));
      }}
      onInput={(e) => {
        const s = e.currentTarget.value;
        setText(s);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => commit(s), 400);
      }}
      onBlur={(e) => commit(e.currentTarget.value)}
    />
  );
}

export const PDF_RE = /\.pdf$/i;
/** 「選んだところに質問」から、PDF の質問の欄に文とページを入れる知らせ（detail: { path, page, text }） */
export const PDF_ASK_EVENT = "icv-pdf-ask";
/** PDF の質問の場所へ移る（detail: { path, id }。左の質問の一覧から押したとき） */
export const PDF_GOTO_EVENT = "icv-pdf-goto";
/** 移る先を覚えておく（PDF をこれから開くときは、開いた画面が受け取る） */
let pendingGoto: { path: string; id: string } | null = null;
/** PDF の質問の場所へ移る。開いている PDF ならすぐ、これから開くなら開いたときに移る */
export function gotoPdfThread(path: string, id: string) {
  pendingGoto = { path, id };
  dispatchEvent(new CustomEvent(PDF_GOTO_EVENT, { detail: { path, id } }));
}

type PagesProps = Parameters<typeof import("./PdfPages.tsx").PdfPages>[0];
let pagesMod: Promise<{ PdfPages: (p: PagesProps) => ComponentChildren }> | null = null;
function LazyPdfPages(props: PagesProps) {
  const [Pages, setPages] = useState<((p: PagesProps) => ComponentChildren) | null>(null);
  useEffect(() => {
    pagesMod ??= import("./PdfPages.tsx");
    let alive = true;
    pagesMod.then((m) => alive && setPages(() => m.PdfPages));
    return () => {
      alive = false;
    };
  }, []);
  return Pages ? <Pages {...props} /> : <p class="empty sub">読み込んでいます…</p>;
}


export function PdfView({ path }: { path: string }) {
  const ws = useWorkspace();
  const pane = usePane();
  const url = `${api.rawUrl(ws.id, path)}&v=${useFileVersion(path)}`;
  // 探す。q は打った文字（少し待ってから探す）、i は選んでいる当たり、n は選び直した回数
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState("");
  // from: そのページから先の初めの当たりを 1 番目にする（質問を押して、その場所へ移るとき）
  const [find, setFind] = useState<{ q: string; i: number; n: number; from?: number }>({ q: "", i: 0, n: 0 });
  const [found, setFound] = useState<{ total: number; busy: boolean; cur: number }>({ total: 0, busy: false, cur: -1 });
  const findBox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const t = setTimeout(() => setFind((f) => (f.q === findText ? f : { q: findText, i: 0, n: f.n + 1 })), 250);
    return () => clearTimeout(t);
  }, [findText]);
  const step = (d: 1 | -1) => found.total && setFind((f) => ({ ...f, i: f.i + d, n: f.n + 1 }));
  const openFind = () => {
    setFindOpen(true);
    const sel = getSelection()?.toString().trim() ?? "";
    if (sel && !sel.includes("\n") && sel.length <= 100) setFindText(sel);
    requestAnimationFrame(() => {
      findBox.current?.focus();
      findBox.current?.select();
    });
  };
  const closeFind = () => {
    setFindOpen(false);
    setFindText("");
  };
  // ⌘F（Ctrl+F）で探す欄。⌘G・⇧⌘G で次・前（選んでいるペインのときだけ）
  const stepRef = useRef(step);
  stepRef.current = step;
  useEffect(() => {
    if (!pane.focused) return;
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      const typing = !!(e.target as HTMLElement | null)?.closest?.("textarea, input, select, [contenteditable]") && e.target !== findBox.current;
      if (mod && !e.shiftKey && !e.altKey && k === "f" && !typing) {
        e.preventDefault();
        openFind();
      } else if (mod && k === "g" && findBox.current) {
        e.preventDefault();
        stepRef.current(e.shiftKey ? -1 : 1);
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [pane.focused]);
  /** 質問するページ（空ならこの PDF 全体）。PDF ごとに覚える */
  const [page, setPage] = useStored<string>(`icv.pdfPage.${ws.id}.${path}`, (v) => v ?? "", String);
  const [side, setSide] = useStored<boolean>("icv.pdfAsk", (v) => v !== "0", (v) => (v ? "1" : "0"));
  const [zoom, setZoom] = useStored<Zoom>("icv.pdfZoom", (v) => (v === "page" ? "page" : v && v !== "fit" && Number(v) > 0 ? Number(v) : "fit"), String);
  const [pages, setPages] = useState(0);
  const [cur, setCur] = useState(1);
  const [jump, setJump] = useState<{ page: number; n: number } | null>(null);
  /** 今の倍率（「幅に合わせる」のときも、計算した倍率） */
  const [scale, setScale] = useState(1);

  /** 選んだところから質問するときの、はじめの文（n が変わると質問の欄を作り直して入れる） */
  // spot は選んだ文そのもの（質問に覚えさせ、あとで押したとき、そこへ移って色を付ける）
  const [seed, setSeed] = useState<{ text: string; n: number; spot?: string; page?: number }>({ text: "", n: 0 });
  const threads = ws.threads.filter((t) => t.path === path && !t.page);
  const pageNum = Math.trunc(Number(page));
  const hasPage = page.trim() !== "" && Number.isFinite(pageNum) && pageNum >= 1;

  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ path: string; page: number; text: string }>).detail;
      if (d.path !== path) return;
      setSide(true);
      setPage(String(d.page));
      // 質問の文は「選んだ文」の形（SelectionAsk の quote）。かぎかっこと、長いときの … を外して、選んだ文に戻す
      const spot = d.text.trim().replace(/^「/, "").replace(/」$/, "").replace(/…$/, "").slice(0, 300);
      setSeed((s) => ({ text: d.text, n: s.n + 1, spot, page: d.page }));
    };
    addEventListener(PDF_ASK_EVENT, on);
    return () => removeEventListener(PDF_ASK_EVENT, on);
  }, [path]);

  // 質問の場所へ移る（ページへ。選んで聞いた質問なら、その文に色を付ける）。左の一覧から押したときも、欄の札を押したときも
  const gotoRef = useRef<(t: { pdfPage?: number; pdfText?: string }) => void>(() => {});
  gotoRef.current = (t) => {
    if (!t.pdfPage) return;
    if (t.pdfText) {
      setFindOpen(true);
      setFindText(t.pdfText);
      setFind((f) => ({ q: t.pdfText!, i: 0, n: f.n + 1, from: t.pdfPage }));
    } else goPage(t.pdfPage);
  };
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ path: string; id: string }>).detail;
      if (d.path !== path) return;
      const t = ws.threads.find((x) => x.id === d.id);
      if (!t) return;
      pendingGoto = null;
      setSide(true);
      gotoRef.current(t);
    };
    // 開く前に頼まれていたら、ここで移る（質問の一覧がまだ読めていなければ、読めたときに）
    if (pendingGoto?.path === path) on(new CustomEvent(PDF_GOTO_EVENT, { detail: pendingGoto }));
    addEventListener(PDF_GOTO_EVENT, on);
    return () => removeEventListener(PDF_GOTO_EVENT, on);
  }, [path, ws.threads]);

  // 読み込む前でも覚えておく（読み終えたら移る）
  const goPage = (n: number) => setJump((j) => ({ page: Math.max(1, pages ? Math.min(pages, n) : n), n: (j?.n ?? 0) + 1 }));
  const clampZoom = (z: number) => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(z * 100) / 100));
  // 10% ずつ。きりのよい値（90%・100%・110%…）にそろえる
  const zoomBy = (dir: 1 | -1) => {
    const now = Math.round(scale * 100) / 100;
    const next = dir > 0 ? Math.floor(now / ZOOM_STEP + 1e-6) * ZOOM_STEP + ZOOM_STEP : Math.ceil(now / ZOOM_STEP - 1e-6) * ZOOM_STEP - ZOOM_STEP;
    setZoom(clampZoom(next));
  };

  return (
    <div class="code pdf-wrap" data-pdf={path}>
      <div class="code-head">
        {/* ファイルの名前はタブに出ているので、帯には出さない（道具だけ） */}
        {pages > 0 && (
          <>
            {/* ページ: ‹ [3] / 12 › */}
            <span class="pdf-group" role="group" aria-label="ページ">
              <button class="pdf-btn" title="前のページ" disabled={cur <= 1} onClick={() => goPage(cur - 1)}>
                ‹
              </button>
              <NumBox cls="pdf-num" value={cur} min={1} max={pages} step={1} title="ページの番号（↑↓・▲▼か、入れて Enter で移る）" onCommit={goPage} />
              <span class="pdf-of">/ {pages}</span>
              <button class="pdf-btn" title="次のページ" disabled={cur >= pages} onClick={() => goPage(cur + 1)}>
                ›
              </button>
            </span>
            {/* 倍率: − [87%] ＋ ▾ */}
            <span class="pdf-group" role="group" aria-label="倍率">
              <button class="pdf-btn" title="小さく（10%。⌘＋ホイール・ピンチでも細かく変えられる）" onClick={() => zoomBy(-1)}>
                −
              </button>
              <NumBox
                cls="pdf-num"
                value={Math.round(scale * 100)}
                min={ZOOM_MIN * 100}
                max={ZOOM_MAX * 100}
                step={5}
                title="倍率（%）。↑↓・▲▼で 5% ずつ、数を入れて Enter"
                onCommit={(n) => setZoom(clampZoom(n / 100))}
              />
              <span class="pdf-of">%</span>
              <button class="pdf-btn" title="大きく（10%。⌘＋ホイール・ピンチでも細かく変えられる）" onClick={() => zoomBy(1)}>
                ＋
              </button>
              <ZoomMenu zoom={zoom} onPick={setZoom} />
            </span>
          </>
        )}
        {findOpen && (
          <span class="pdf-group pdf-find" role="search">
            <input
              ref={findBox}
              class="pdf-find-q"
              placeholder="PDF の中を探す"
              value={findText}
              onInput={(e) => setFindText(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  // 打った直後なら、待たずに探す
                  if (find.q !== findText) setFind((f) => ({ q: findText, i: 0, n: f.n + 1 }));
                  else step(e.shiftKey ? -1 : 1);
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  closeFind();
                }
              }}
            />
            <span class="pdf-of pdf-find-count">
              {!find.q.trim() ? "" : found.total && found.cur >= 0 ? `${found.cur + 1} / ${found.total}${found.busy ? "…" : ""}` : found.busy ? "探しています…" : "なし"}
            </span>
            <button class="pdf-btn" title="前へ（⇧Enter・⇧⌘G）" disabled={!found.total} onClick={() => step(-1)}>
              ↑
            </button>
            <button class="pdf-btn" title="次へ（Enter・⌘G）" disabled={!found.total} onClick={() => step(1)}>
              ↓
            </button>
            <button class="pdf-btn" title="閉じる（Esc）" onClick={closeFind}>
              ✕
            </button>
          </span>
        )}
        <span class="pdf-group pdf-acts">
          <button class={`pdf-btn ${findOpen ? "on" : ""}`} title="PDF の中を探す（⌘F）" aria-label="探す" onClick={() => (findOpen ? closeFind() : openFind())}>
            🔍
          </button>
          <a class="pdf-btn" href={url} target="_blank" rel="noopener" title="ブラウザの PDF ビューアで開く（印刷など）" aria-label="ブラウザで開く">
            ↗
          </a>
          <button
            class={`pdf-btn pdf-ask-toggle ${side ? "on" : ""}`}
            aria-pressed={side}
            title={side ? "質問の欄を隠す" : "質問の欄を出す"}
            aria-label="質問の欄"
            onClick={() => setSide(!side)}
          >
            💬{threads.length > 0 && <span class="pdf-count">{threads.length}</span>}
          </button>
        </span>
      </div>
      <div class="pdf-body">
        <LazyPdfPages key={`${ws.id}:${path}`} id={`${ws.id}:${path}`} url={url} zoom={zoom} onInfo={setPages} onPage={setCur} jump={jump} onScale={setScale} onZoom={(z) => setZoom(clampZoom(z))}
          find={findOpen && find.q.trim() ? find : null}
          onFound={(total, busy, cur) => setFound({ total, busy, cur })}
        />
        {side && (
          <aside class="pdf-ask">
            <h3>この PDF に質問する</h3>
            <label class="pdf-page-field">
              ページ
              <input type="number" min={1} inputMode="numeric" placeholder="全体" value={page} onInput={(e) => setPage(e.currentTarget.value)} />
              <button class="link" onClick={() => setPage(String(cur))} title="いま見ているページにする">
                今のページ（{cur}）
              </button>
            </label>
            <small class="sub">{hasPage ? `${pageNum} ページ目について聞く` : "空なら PDF 全体について聞く"}。PDF の文字を選んでも聞けます。</small>
            <QuestionForm
              key={seed.n}
              models={ws.models}
              draftKey={`pdf:${path}`}
              initialText={seed.text}
              autoFocus={seed.n > 0}
              placeholder={hasPage ? `例: ${pageNum} ページ目の図は何を表している？` : "例: この資料の要点を教えて"}
              onSubmit={async (q, p) => {
                // 選んで聞いたときは、その文も覚えさせる（同じページのままで、質問の文に選んだ文が残っているときだけ）
                const spot = seed.spot && hasPage && seed.page === pageNum && q.replace(/\s+/g, "").includes(seed.spot.replace(/\s+/g, "").slice(0, 40)) ? seed.spot : undefined;
                const t = await api.ask(ws.id, { question: q, path, pdfPage: hasPage ? pageNum : undefined, pdfText: spot, model: p.model, length: p.length });
                focusCard(t.id);
              }}
            />
            <p class="sub pdf-note">Claude が PDF を読んで答えます。大きい PDF は、ページを決めると速く答えられます。</p>
            {/* 札の見出しを押すと、その質問の場所（ページ・選んだ文）へ移る */}
            {[...threads].reverse().map((t) => (
              <div
                key={t.id}
                class={t.pdfPage ? "pdf-thread" : undefined}
                title={t.pdfPage ? `押すと ${t.pdfPage} ページ目${t.pdfText ? "の、選んだ文" : ""}へ移る` : undefined}
                onClick={(e) => {
                  const el = e.target as HTMLElement;
                  if (!el.closest(".thread-head") || el.closest("button, a, input, textarea, select")) return;
                  gotoRef.current(t);
                }}
              >
                <ThreadView thread={t} />
              </div>
            ))}
          </aside>
        )}
      </div>
    </div>
  );
}

/** 倍率の「▾」のメニュー。よく使う大きさ */
const PRESETS: { z: Zoom; label: string; desc: string }[] = [
  { z: "fit", label: "幅に合わせる", desc: "ページの幅を欄の幅に合わせる" },
  { z: "page", label: "ページ全体", desc: "1 ページがちょうど収まる大きさ" },
  { z: 1, label: "100%", desc: "元の大きさ" },
];
function ZoomMenu({ zoom, onPick }: { zoom: Zoom; onPick: (z: Zoom) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("pointerdown", down, true);
    addEventListener("keydown", key);
    return () => {
      removeEventListener("pointerdown", down, true);
      removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <span class="pdf-zoom-menu" ref={box}>
      <button class="pdf-btn" aria-expanded={open} title="よく使う大きさ" onClick={() => setOpen(!open)}>
        ▾
      </button>
      {open && (
        <div class="pdf-menu" role="menu">
          {PRESETS.map((p) => (
            <button
              key={String(p.z)}
              role="menuitemradio"
              aria-checked={zoom === p.z}
              onClick={() => {
                onPick(p.z);
                setOpen(false);
              }}
            >
              <span class="pdf-check">{zoom === p.z ? "✓" : ""}</span>
              <span>{p.label}</span>
              <small class="sub">{p.desc}</small>
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
