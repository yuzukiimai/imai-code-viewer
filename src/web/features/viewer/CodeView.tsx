// コードを表示する。
// - 行番号（か、その左の「+」）を押すと、その行に質問やメモを書く欄を開く。Shift を押しながら別の行番号を押すと、範囲を選べる
// - ファイルを開いたら先頭から。前に開いたファイルなら、前に読んでいた所から（scroll-memory.ts。ペインの本体で覚える）
// - 質問とメモは、その範囲の最後の行の下に出す。ファイル全体への質問は上に出す
// - URL の L=〇〇 の行へ移動して、色を付ける
// - .md のファイルは、プレビュー（features/markdown/MarkdownPreview.tsx）とコードを切り替えられる
// - 見出しの「読んだ」で、読み終えた印を付ける
// - 見出しの「関係する文書」で、このファイルのことが書いてある .md を出す（RelatedDocsMenu.tsx）
// - ⌘F / Ctrl+F でファイル内検索（コードで見ているとき。プレビューではブラウザの検索を使う）
// - 見出しの「日本語」で、コードの右に日本語訳を出す（features/learn/）
// - 見出しの「JS にする」「やさしく」「JS＋やさしく」で、書き直したものを右のペインに出す（ConvertButtons.tsx）
// - 見出しの「学ぶ ▾」で、ファイルの概要・理解度チェック（決まった質問）・ファイル全体への質問（LearnMenu.tsx）
// - 名前にマウスを置くと説明、⌘（Ctrl）+ クリックで定義へ、⌘ + Shift + クリックで参照（features/nav/）
// - 右クリックでメニュー（定義・参照・呼び出し階層・文法の解説・質問・メモ・変更履歴）（LineMenu.tsx）
// - 名前をふつうにクリックすると、ファイルの中の同じ名前を光らせる（Esc か、名前でない所のクリックで消える）
// - 記号・キーワードにマウスを置くと文法の解説。カッコは深さで色分けし、置くと組を光らせる（lib/syntax/）
// - 比べる元から変わったファイルは、足した行を緑、消した行を赤で（その場所に）出す。「分割」で左右に分ける（左が変わる前、右が今）。PR/MR のコメントも行の下に出す（features/changes/）
// - 消したファイルは、変わる前の中身を全部赤で出す（質問・メモは付けられない）
// - 変わった JS・TS のファイルは、上に「何が変わったか」（関数・型などの名前の単位）を出す
import { sameRouteListeners } from "../../app/route.ts";
import { MDSIDE_EVENT } from "../workspace/panes.ts";
import { focusCard } from "../../lib/focus-card.ts";
import { Fragment } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { findInText, type TextMatch } from "../../../shared/search-matcher.ts";
import type { ReviewThread, SearchQuery } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { around, headingAbove, type Span } from "../../lib/fold.ts";
import { highlight } from "../../lib/highlight.ts";
import { markInHtml, type MarkRange } from "../../lib/mark.ts";
import { renderInline } from "../../lib/markdown/render.ts";
import { analyzeCode } from "../../../shared/syntax/code-syntax.ts";
import { isJsLike } from "../../../shared/syntax/declarations.ts";
import { glossaryMatcher } from "../../lib/glossary-match.ts";
import { groupByPlace } from "../annotations/group.ts";
import { ReviewThreadView } from "../changes/ReviewThreadView.tsx";
import { SymbolChangesBar } from "../changes/SymbolChangesBar.tsx";
import type { OldRow } from "../changes/split-diff.ts";
import { markAddedWords, useFileDiff, useReviewByLine } from "../changes/useFileDiff.ts";
import { LineComposer } from "../annotations/LineComposer.tsx";
import { LineItemsView } from "../annotations/LineItemsView.tsx";
import { FileIcon } from "../files/FileIcon.tsx";
import { groupLines } from "../learn/ja-groups.ts";
import { JaBar } from "../learn/JaBar.tsx";
import { useJa } from "../learn/useJa.ts";
import { useRichContent } from "../markdown/useRichContent.ts";
import { codePosAt } from "../../lib/caret.ts";
import { HoverPopup } from "../nav/HoverPopup.tsx";
import { useCodeHover } from "../nav/useCodeHover.ts";
import { MarkdownPreview } from "../markdown/MarkdownPreview.tsx";
import { QuestionForm } from "../threads/QuestionForm.tsx";
import { ThreadView } from "../threads/ThreadView.tsx";
import { useWorkspace } from "../workspace/context.ts";
import { FindBar } from "./FindBar.tsx";
import { RelatedDocsMenu } from "./RelatedDocsMenu.tsx";
import { FileBar, isTestPath, useFileSummary } from "./FileBar.tsx";
import { OutlineMenu } from "./OutlineMenu.tsx";
import { HtmlPreview } from "./HtmlPreview.tsx";
import { FoldBar, FoldToggle, useFold } from "./Fold.tsx";
import { useAnnotationsShown, useDiffFold, useDiffSplit, useDiffView, useFileBarShown, useHtmlPreview, useJaView, useMdPreview } from "./preferences.ts";
import { ASK_AT_EVENT, FIND_EVENT, seedText, setLastWord, takeAsk, takeFind } from "../../lib/handoff.ts";
import { LineMenu, type LineMenuAt } from "./LineMenu.tsx";
import { LearnMenu } from "./LearnMenu.tsx";
import { ConvertButtons } from "./ConvertButtons.tsx";
import { PairMenu } from "./PairMenu.tsx";
import { usePane } from "../workspace/pane-context.ts";
import type { ComposerMode } from "../annotations/LineComposer.tsx";

export type Range = { start: number; end: number };

/** ファイル全体への質問欄を開いているときの印 */
const WHOLE_FILE: Range = { start: 0, end: 0 };

/** 移ってきた行の印（ファイルごと。開いている間だけ覚える） */
const navMarks = new Map<string, Range>();
export function CodeView({
  path,
  lines,
  forcePreview = false,
  forceCode = false,
}: {
  path: string;
  lines: Range | null;
  /** Markdown のプレビューのタブ（いつもプレビュー） */
  forcePreview?: boolean;
  /** 横にプレビューを出しているとき、.md をコードで見せる（切り替えも隠す） */
  forceCode?: boolean;
}) {
  const ws = useWorkspace();
  /** 分けているとき、選んでいるペインだけがキー操作・「ここに質問」を受ける */
  const pane = usePane();
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState("");
  /** 入力欄（質問・メモ）を開いている範囲 */
  const [composing, setComposing] = useState<Range | null>(null);
  /** 入力欄に、はじめから入れておくもの（右クリックのメニューから開いたとき） */
  const [composeInit, setComposeInit] = useState<{ mode: ComposerMode; text?: string; n: number } | null>(null);
  const [menu, setMenu] = useState<LineMenuAt | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const isMd = /\.(md|markdown)$/i.test(path);
  const [mdPreview, setMdPreview] = useMdPreview();
  const changed = ws.changedFiles.get(path);
  /** 消したファイル（今のフォルダには無い）。変わる前の中身を、コードの表示だけで見せる */
  const deleted = changed?.status === "deleted" && !ws.fileSet.has(path);
  const isHtml = /\.html?$/i.test(path);
  const [htmlPreview, setHtmlPreview] = useHtmlPreview();
  const site = useSiteUrl(path, isHtml && htmlPreview && !deleted);
  const preview = ((isMd && (forcePreview || (mdPreview && !forceCode))) || (isHtml && htmlPreview)) && !deleted;
  const read = !!ws.reads[path];
  /** ファイル内検索。null なら帯を閉じている */
  const [find, setFind] = useState<SearchQuery | null>(null);
  const [findIndex, setFindIndex] = useState(0);
  const [findFocus, setFindFocus] = useState(0);
  /** クリックした名前。ファイルの中の同じ名前を光らせる */
  const [sameName, setSameName] = useState<string | null>(null);
  const sameNameRef = useRef(sameName);
  sameNameRef.current = sameName;
  const [jaView, setJaView] = useJaView(path);
  const showJa = jaView && !preview && !deleted;
  // 日本語訳は、JS・TS 以外のファイルではホバーにも出すので、訳を出していなくても読む
  const ja = useJa(path, !preview && !deleted);
  const [diffView, setDiffView] = useDiffView();
  const [fileBarShown] = useFileBarShown();
  const [annotationsShown] = useAnnotationsShown();
  const textLines = useMemo(() => text?.split("\n") ?? null, [text]);
  const { view: diff, pending: diffPending } = useFileDiff(path, diffView && !preview, textLines);
  const [diffFold, setDiffFold] = useDiffFold(false);
  /** たたんで出すときは、差分が届くまで中身を出さない（全部を出してからたたむと、読んでいた所へ戻る位置がずれるため） */
  const waiting = diffFold && diffPending;
  const [diffSplit, setDiffSplit] = useDiffSplit();
  /** 左右に分けて出すときの、行の組み合わせ。新しいファイルは左が全部空くので、分けない */
  const split = diffSplit && changed?.status !== "added" ? (diff?.split ?? null) : null;
  const { byLine: reviewByLine, byRemoved: reviewByRemoved, top: reviewTop, marked: reviewMarked } = useReviewByLine(path, diff, deleted);
  const rootRef = useRef<HTMLDivElement>(null);
  // 上の帯の高さを --head-h に入れる（狭いペインで帯が折り返して高くなっても、探す帯をその下に付けるため）
  useEffect(() => {
    const root = rootRef.current;
    const head = root?.querySelector<HTMLElement>(":scope > .code-head");
    if (!root || !head) return;
    const ro = new ResizeObserver(() => root.style.setProperty("--head-h", `${head.offsetHeight}px`));
    ro.observe(head);
    return () => ro.disconnect();
    // 読み込みが終わるまで、見出しは無い
  }, [text === null, !!error]);
  /** 自分で選んだ行（行番号・「+」・選んだところに質問）。URL の L= がこれと同じなら、移動も光らせもしない */
  const [picked, setPicked] = useState<Range | null>(null);
  const pick = (r: Range) => {
    setPicked(r);
    setMark(null);
    ws.openFile(path, r, { replace: true });
  };
  /** よそから移ってきた行（定義へ・検索・質問の一覧など） */
  const navLines = lines && !(picked && picked.start === lines.start && picked.end === lines.end) ? lines : null;
  /** 移ってきた行の印。消えずに残し、タブを切り替えて戻っても出す（ファイルごとに覚える）。自分で行を選ぶか Esc で消す */
  const [mark, setMarkState] = useState<Range | null>(() => navMarks.get(path) ?? null);
  const setMark = (r: Range | null) => {
    if (r) navMarks.set(path, r);
    else navMarks.delete(path);
    setMarkState(r);
  };
  useEffect(() => setMarkState(navMarks.get(path) ?? null), [path]);
  /** 同じ行へもう一度移ったとき（URL が変わらない）にも、印を付け直して光らせるための数 */
  const [navAgain, setNavAgain] = useState(0);
  useEffect(() => {
    if (navLines) setMark(navLines);
  }, [navLines?.start, navLines?.end, path, navAgain]);
  const navLinesRef = useRef(navLines);
  navLinesRef.current = navLines;
  useEffect(() => {
    const again = () => navLinesRef.current && setNavAgain((n) => n + 1);
    sameRouteListeners.add(again);
    return () => void sameRouteListeners.delete(again);
  }, []);
  // Esc で印を消す。ただし、入力欄にいるときと、小窓（メニュー・検索の欄など）が開いているときは、そちらを閉じる Esc なので消さない。
  // 小窓が Esc で先に閉じても分かるように、ほかより先（capture）に見る
  useEffect(() => {
    if (!mark) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const a = document.activeElement as HTMLElement | null;
      if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return;
      if (document.querySelector(".related-pop, .line-menu, .tab-menu, .keys-pop, .branch-pop, .map-menu, .find-bar, .hover-pop, dialog[open]")) return;
      if (sameNameRef.current) return; // 光らせた名前を先に消す
      setMark(null);
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, [mark, path]);
  /** 帯「このファイル」の中身。import の行の色にも使う */
  const sum = useFileSummary(path, !deleted && text !== null);
  const importGroup = useMemo(() => {
    const m = new Map<number, string>();
    for (const l of sum?.importLines ?? []) for (let n = l.from; n <= l.to; n++) m.set(n, l.group === "lib" ? "tool" : l.group);
    return m;
  }, [sum]);
  /** テスト ⇄ 本体 */
  const pair = sum ? (isTestPath(path) ? sum.testOf : sum.tests) : [];

  // ⌘F / Ctrl+F で検索の帯を開く（プレビューのときと、文字の入力欄の中では、ブラウザの検索に任せる）。
  // 選んでいる文字（帯を閉じていたときは、最後にクリックした名前も）を入れる。
  // ⌘G・F3 で次、⇧⌘G・⇧F3 で前。Esc で閉じる（入力欄の外でも）
  const findRef = useRef({ open: false, count: 0 });
  useEffect(() => {
    if (preview || !pane.focused) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el?.closest?.("textarea, input, select, [contenteditable]") && !el?.closest?.(".find-bar");
      const mod = e.metaKey || e.ctrlKey;
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "f") {
        if (typing) return;
        e.preventDefault();
        const sel = getSelection()?.toString() ?? "";
        const seed = sel.trim() && !sel.includes("\n") && sel.length <= 100 ? sel.trim() : findRef.current.open ? "" : seedText();
        setFind((f) => (seed ? { ...(f ?? {}), q: seed } : (f ?? { q: "" })));
        setFindFocus((n) => n + 1);
      } else if (((mod && e.key.toLowerCase() === "g") || e.key === "F3") && findRef.current.open) {
        e.preventDefault();
        const n = findRef.current.count;
        if (n) setFindIndex((i) => (i + (e.shiftKey ? -1 : 1) + n) % n);
      } else if (e.key === "Escape" && findRef.current.open && !typing) {
        setFind(null);
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [preview, pane.focused]);

  // 別のファイルに移ったら、入力欄を閉じ、光らせた名前を消す。
  // 下の「質問欄を開く」より先に置く（後だと、別のファイルを開いて質問するときに、開いた欄をすぐ閉じてしまう）
  useEffect(() => {
    setComposing(null);
    setSameName(null);
  }, [path]);

  // 「選んだところに質問」などから、行かファイル全体の質問欄を、文を入れて開く
  useEffect(() => {
    if (!pane.focused) return;
    const take = () => {
      const a = takeAsk(path);
      if (!a) return;
      setComposeInit((c) => ({ mode: "ask", text: a.text, n: (c?.n ?? 0) + 1 }));
      setComposing(a.start > 0 ? { start: a.start, end: a.end } : WHOLE_FILE);
      if (a.start > 0) pick({ start: a.start, end: a.end });
      else rootRef.current?.closest(".main")?.scrollTo({ top: 0 });
    };
    take();
    addEventListener(ASK_AT_EVENT, take);
    return () => removeEventListener(ASK_AT_EVENT, take);
  }, [path, pane.focused]);

  // 検索の結果から開いたら、同じ言葉でファイル内検索を開く
  useEffect(() => {
    if (!pane.focused) return;
    const take = () => {
      const q = takeFind(path);
      if (q) {
        setFind(q);
        setFindFocus((n) => n + 1);
      }
    };
    take();
    addEventListener(FIND_EVENT, take);
    return () => removeEventListener(FIND_EVENT, take);
  }, [path, pane.focused]);

  useEffect(() => {
    let alive = true;
    setError("");
    (deleted ? api.oldText(ws.id, path) : api.file(ws.id, path))
      .then((r) => alive && setText(r.text))
      .catch((e) => alive && (setText(null), setError(e.message)));
    return () => {
      alive = false;
    };
  }, [ws.id, path, ws.filesVersion, deleted]);

  useEffect(() => {
    if (sameName) setLastWord(sameName);
  }, [sameName]);
  useEffect(() => {
    if (!sameName) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSameName(null);
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [sameName]);

  // プレビューのときは色付けをしない（大きな文書で無駄に重くしないため）
  const html = useMemo(
    () => (text === null ? [] : preview ? [] : highlight(text, path)),
    [text, path, preview],
  );
  const lineCount = text?.split("\n").length ?? 0;

  // 文法の解説とカッコの組（プレビューのときは作らない）
  const syntax = useMemo(() => (text === null || preview ? null : analyzeCode(text, path)), [text, path, preview]);
  const lineStarts = useMemo(() => {
    const out = [0];
    if (text) for (let i = 0; i < text.length; i++) if (text[i] === "\n") out.push(i + 1);
    return out;
  }, [text]);
  /** 文字の位置 → 行（1 から） */
  const lineOf = (o: number) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid]! <= o) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  const explain = (line: number, col: number) => syntax?.explainAt((lineStarts[line - 1] ?? 0) + col - 1) ?? null;
  const matchTerm = useMemo(() => glossaryMatcher(ws.glossary.entries), [ws.glossary.entries]);
  const termAt = (line: number, col: number) => {
    if (text == null) return null;
    const start = lineStarts[line - 1] ?? 0;
    const end = text.indexOf("\n", start);
    return matchTerm(text.slice(start, end < 0 ? undefined : end), col - 1);
  };

  // カッコに、深さの色と組の印（data-pair）を付けた HTML
  const bracketed = useMemo(() => {
    if (!syntax?.pairs.length) return html;
    const byLine = new Map<number, MarkRange[]>();
    const add = (o: number, len: number, cls: string, id: number) => {
      const line = lineOf(o);
      const col = o - lineStarts[line - 1]!;
      const list = byLine.get(line) ?? [];
      list.push({ start: col, end: col + len, tag: { name: "span", attrs: `class="br ${cls}" data-pair="${id}"` } });
      byLine.set(line, list);
    };
    for (const p of syntax.pairs) {
      // JSX のタグの組は、色を変えずに印だけ付ける（マウスを置くと組が光る）
      const cls = p.tag ? "tag" : `d${p.depth % 3}`;
      add(p.open, p.openLen, cls, p.open);
      add(p.close, p.closeLen, cls, p.open);
    }
    return html.map((h, i) => {
      const ranges = byLine.get(i + 1);
      return ranges ? markInHtml(h, ranges.sort((a, b) => a.start - b.start)) : h;
    });
  }, [html, syntax, lineStarts]);

  // ファイル内検索で当たった所
  const { matches, findError } = useMemo((): { matches: TextMatch[]; findError: string } => {
    if (!find?.q || text === null || preview) return { matches: [], findError: "" };
    try {
      return { matches: findInText(text, find), findError: "" };
    } catch (e) {
      return { matches: [], findError: (e as Error).message };
    }
  }, [find, text, preview]);
  const placed = useRef("");
  // 言葉を変えたら、選んだ行（無ければ、今見ている所）より下の最初の当たりから
  useEffect(() => {
    // ファイルが変わっただけなら、今の当たりのまま（前の行へ引き戻さない）
    const asked = find ? JSON.stringify(find) : "";
    if (matches.length && placed.current === asked) return;
    placed.current = matches.length ? asked : "";
    if (!matches.length) return setFindIndex(0);
    let from = lines?.start ?? 0;
    if (!lines) {
      const box = rootRef.current?.closest(".main")?.getBoundingClientRect();
      const rows = bodyRef.current?.querySelectorAll<HTMLElement>(".line[data-line]") ?? [];
      for (const r of rows) {
        if (box && r.getBoundingClientRect().bottom > box.top + 40) {
          from = Number(r.dataset.line);
          break;
        }
      }
    }
    const i = matches.findIndex((m) => m.line >= from);
    setFindIndex(i < 0 ? 0 : i);
  }, [find?.q, find?.caseSensitive, find?.wholeWord, find?.regex, text]);
  const current = matches[Math.min(findIndex, matches.length - 1)];
  findRef.current = { open: !!find, count: matches.length };

  // 当たった所に色を付けた HTML。当たりの無い行は、色付けの HTML のまま
  const marked = useMemo(() => {
    if (!matches.length) return bracketed;
    const byLine = new Map<number, MarkRange[]>();
    for (const m of matches) {
      const list = byLine.get(m.line) ?? [];
      list.push({ start: m.start, end: m.end, current: m === current });
      byLine.set(m.line, list);
    }
    return bracketed.map((h, i) => {
      const ranges = byLine.get(i + 1);
      return ranges ? markInHtml(h, ranges) : h;
    });
  }, [bracketed, matches, current]);

  // クリックした名前と同じ名前（単語全体・大文字小文字も同じ）に印を付ける
  const named = useMemo(() => {
    if (!sameName || text === null || preview) return marked;
    const byLine = new Map<number, MarkRange[]>();
    for (const m of findInText(text, { q: sameName, caseSensitive: true, wholeWord: true })) {
      byLine.set(m.line, [...(byLine.get(m.line) ?? []), { start: m.start, end: m.end, tag: { name: "span", attrs: 'class="same-name"' } }]);
    }
    return marked.map((h, i) => {
      const ranges = byLine.get(i + 1);
      return ranges ? markInHtml(h, ranges) : h;
    });
  }, [marked, sameName, text, preview]);

  // カッコの上にマウスを置くと、組のカッコを光らせ、間の行に線を引く
  useEffect(() => {
    const el = bodyRef.current;
    if (!el || !syntax?.pairs.length) return;
    let lit: Element[] = [];
    const clear = () => {
      for (const x of lit) x.classList.remove("br-hot", "br-guide");
      lit = [];
    };
    const onOver = (e: MouseEvent) => {
      const br = (e.target as HTMLElement).closest<HTMLElement>(".br");
      if (!br) return;
      clear();
      const id = br.dataset.pair!;
      const pair = syntax.pairs.find((p) => String(p.open) === id);
      lit = [...el.querySelectorAll(`.br[data-pair="${id}"]`)];
      for (const x of lit) x.classList.add("br-hot");
      if (pair) {
        const a = lineOf(pair.open);
        const b = lineOf(pair.close);
        for (let n = a + 1; n < b && n - a < 3000; n++) {
          const line = el.querySelector(`[data-line="${n}"]`);
          if (line) {
            line.classList.add("br-guide");
            lit.push(line);
          }
        }
      }
    };
    const onOut = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest(".br")) clear();
    };
    el.addEventListener("mouseover", onOver);
    el.addEventListener("mouseout", onOut);
    return () => {
      clear();
      el.removeEventListener("mouseover", onOver);
      el.removeEventListener("mouseout", onOut);
    };
  }, [syntax, named]);

  // 今の当たりの行へ移る（言葉か、何番目かが変わったときだけ。ファイルが変わっただけでは動かさない）
  const jumped = useRef("");
  useEffect(() => {
    const to = current ? `${JSON.stringify(find)}#${findIndex}` : "";
    if (jumped.current === to) return;
    jumped.current = to;
    if (current) bodyRef.current?.querySelector(`[data-line="${current.line}"]`)?.scrollIntoView({ block: "center" });
  }, [current]);

  const { byPlace, whole, lost } = useMemo(
    () => groupByPlace(path, ws.threads, ws.notes, (end) => Math.min(end, lineCount)),
    [ws.threads, ws.notes, path, lineCount],
  );

  const arrived = useRef("");
  // 選んだ行へ移動し、少しの間光らせる。行番号・「+」で自分で選んだ行は、動かさない
  useEffect(() => {
    if (!navLines) return void (arrived.current = "");
    if (!html.length || waiting) return;
    // 一度移ったら、ファイルが変わっても引き戻さない
    const to = `${navLines.start}-${navLines.end}#${navAgain}`;
    if (arrived.current === to) return;
    arrived.current = to;
    const rows: HTMLElement[] = [];
    for (let n = navLines.start; n <= navLines.end; n++) {
      const el = bodyRef.current?.querySelector<HTMLElement>(`.line[data-line="${n}"]`);
      if (el) rows.push(el);
    }
    rows[0]?.scrollIntoView({ block: "center" });
    for (const el of rows) el.animate?.([{ background: "#bd93f966" }, { background: "transparent" }], 1600);
  }, [navLines?.start, navLines?.end, html.length, path, navAgain, waiting]);

  // 日本語訳の区切り。訳が無ければ、全部の行を 1 つのまとまりにする
  const groups = useMemo(
    () => (showJa && ja?.blocks ? groupLines(lineCount, ja.blocks) : [{ start: 1, end: lineCount }]),
    [showJa, ja, lineCount],
  );
  const jaHtml = (s: string) => renderInline(s, { dir: "", isFile: (p) => ws.fileSet.has(p), isDir: (p) => ws.dirSet.has(p) });
  const onRichClick = useRichContent(bodyRef, [ja]);
  const jaAt = useMemo(() => {
    const blocks = ja?.blocks;
    if (!blocks?.length || isJsLike(path)) return undefined;
    return (line: number) => blocks.find((b) => line >= b.start && line <= b.end)?.ja ?? null;
  }, [ja, path]);
  // TS 以外のファイル（シェル・YAML など）の文法とキーの説明。見分け方と辞書は大きいので、そういうファイルを開いたときに読み込む
  const [otherMod, setOtherMod] = useState<typeof import("../../lib/syntax/other-resolve.ts") | null>(null);
  useEffect(() => {
    if (isJsLike(path) || otherMod) return;
    import("../../lib/syntax/other-resolve.ts").then(setOtherMod);
  }, [path]);
  const otherAt = useMemo(() => {
    if (!otherMod || text === null || isJsLike(path) || !otherMod.otherLangOf(path)) return undefined;
    const lines = text.split("\n");
    return (line: number, col: number) => otherMod.otherAt(path, lines, line, col - 1);
  }, [otherMod, text, path]);
  const hover = useCodeHover(path, bodyRef, !preview && text !== null, explain, termAt, jaAt, otherAt);
  const onBodyClick = (e: MouseEvent) => {
    if ((e.metaKey || e.ctrlKey) && !(e.target as HTMLElement).closest("a, button, .hover-pop")) {
      const pos = codePosAt(e.clientX, e.clientY);
      if (pos) {
        e.preventDefault();
        hover.close();
        ws.nav.go(e.shiftKey ? "references" : "definition", path, pos.line, pos.col);
        return;
      }
    }
    // ふつうのクリック: 名前なら同じ名前を光らせる（文字を選んでいるとき・ボタンや説明の上は何もしない）
    const target = e.target as HTMLElement;
    if (!e.metaKey && !e.ctrlKey && !target.closest("a, button, .hover-pop, .ln, .inline-block") && !getSelection()?.toString()) {
      const pos = codePosAt(e.clientX, e.clientY);
      setSameName(pos?.word && /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(pos.word) ? pos.word : null);
    }
    onRichClick(e);
  };

  /** 選んでいる行（入力欄を開いている範囲） */
  const selected = composing && composing.start > 0 ? composing : null;

  const compose = (r: Range, mode: ComposerMode, text?: string) => {
    setComposeInit({ mode, text, n: (composeInit?.n ?? 0) + 1 });
    setComposing(r);
    pick(r);
  };
  const onContextMenu = (e: MouseEvent) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>(".line[data-line]");
    if (!row || deleted || (e.target as HTMLElement).closest(".inline-block, .hover-pop")) return;
    e.preventDefault();
    hover.close();
    const line = Number(row.dataset.line);
    const pos = codePosAt(e.clientX, e.clientY);
    const word = pos?.line === line && pos.word && /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(pos.word) ? pos.word : null;
    const rows = selected && selected.start !== selected.end && line >= selected.start && line <= selected.end ? selected : null;
    if (word) setSameName(word);
    setMenu({ x: e.clientX, y: e.clientY, line, col: pos?.line === line ? pos.col : 1, word, rows });
  };
  const inSel = (n: number) => !!selected && n >= selected.start && n <= selected.end;
  // 再生中のツアーのステップの行
  const tourStep = ws.tourPlay ? ws.tours.find((t) => t.id === ws.tourPlay!.id)?.steps?.[ws.tourPlay.step] : undefined;
  const tourRange = tourStep && tourStep.path === path ? tourStep : null;
  const inTour = (n: number) => !!tourRange && n >= tourRange.startLine && n <= tourRange.endLine;

  // 行番号を押したら、その行に質問・メモを書く欄を開く。Shift なら、選んでいる行からその行までに広げる
  const onLineNumber = (n: number, shift: boolean) => {
    const base = selected ?? picked;
    const r = shift && base ? { start: Math.min(base.start, n), end: Math.max(base.end, n) } : { start: n, end: n };
    pick(r);
    if (!deleted) setComposing(r);
  };

  // 変わっていない所をたたむ。質問・メモ・指摘のある行はたたまず、移ってきた行・検索の当たり・入力欄の行は開く
  const foldOn = diffFold && !!diff;
  const keep: Span[] = [];
  const reveal: Span[] = [];
  if (foldOn) {
    for (const n of diff.added) keep.push(around(n));
    for (const after of diff.removedAfter.keys()) keep.push(around(after + 1, after));
    if (annotationsShown) for (const n of byPlace.keys()) keep.push(around(n));
    for (const n of reviewByLine.keys()) keep.push(around(n));
    for (const r of [navLines, mark, selected, tourRange && { start: tourRange.startLine, end: tourRange.endLine }, current && { start: current.line, end: current.line }]) if (r) reveal.push(around(r.start, r.end));
  }
  const folding = useFold(foldOn, lineCount, keep, reveal);
  const renderRow = (h: string, n: number) => {
    if (!folding.hidden(n)) return renderLine(h, n);
    const span = folding.at(n);
    return span && <FoldBar key={`fold-${n}`} span={span} total={lineCount} heading={headingAbove((k) => textLines?.[k - 1], span.end)} onOpen={folding.open} />;
  };

  // 読めなくても、見出し（パス）は出す
  if (error)
    return (
      <div class="code" data-path={path}>
        <div class="code-head">
          <FileIcon path={path} />
          <code class="code-path">{path}</code>
        </div>
        <div class="pane-empty error">{error}</div>
      </div>
    );
  if (text === null) return <div class="pane-empty" ref={rootRef}>読み込み中…</div>;

  return (
    <div class={`code ${preview && isHtml ? "html-wrap" : ""}`} ref={rootRef} data-path={path}>
      <div class="code-head">
        <FileIcon path={path} />
        <code class="code-path">{path}</code>
        <span class="spacer" />
        {/* 並び: 表示の切り替え・横にプレビュー・目次・関係する文書・テストへ・日本語・差分・分割・読んだ・学ぶ */}
        {deleted && <span class="chg-deleted">消したファイル（変わる前の中身）</span>}
        {changed?.oldPath && (
          <small class="chg-old" title="名前を変えたファイル">
            ← {changed.oldPath}
          </small>
        )}
        {isMd && !deleted && !forcePreview && !forceCode && (
          <button class={`toggle ${mdPreview ? "on" : ""}`} title="Markdown を、整えた表示（プレビュー）と元の文字（コード）で切り替える" onClick={() => setMdPreview(!mdPreview)}>
            {mdPreview ? "コードで見る" : "プレビューで見る"}
          </button>
        )}
        {isHtml && !deleted && (
          <button class={`toggle ${htmlPreview ? "on" : ""}`} title="HTML を、ブラウザで開いたときの見た目（プレビュー）と元の文字（コード）で切り替える" onClick={() => setHtmlPreview(!htmlPreview)}>
            {htmlPreview ? "コードで見る" : "プレビューで見る"}
          </button>
        )}
        {isHtml && !deleted && htmlPreview && site.url && (
          <a class="toggle" href={site.url} target="_blank" rel="noopener" title="プレビューを、ブラウザの別のタブで開く">
            ↗
          </a>
        )}
        {isMd && !deleted && !forcePreview && (
          <button class={`toggle ${forceCode ? "on" : ""}`} aria-pressed={!!forceCode} title="VS Code の「横にプレビューを開く」と同じ。ほかのペインで md を開くと、プレビューもその md に替わる" onClick={() => dispatchEvent(new Event(MDSIDE_EVENT))}>
            🔍 横にプレビュー
          </button>
        )}
        {!deleted && <OutlineMenu path={path} sum={sum} />}
        {!deleted && <RelatedDocsMenu path={path} />}
        {!deleted && pair.length > 0 && (
          <PairMenu pair={pair} label={isTestPath(path) ? "本体へ" : "テストへ"} />
        )}
        {!preview && !deleted && (
          <button class="toggle" aria-pressed={jaView} title="このファイルだけ、日本語訳を出す・隠す（すべてのファイルは上の「日本語訳 オン／オフ」で）" onClick={() => setJaView(!jaView)}>
            日本語
          </button>
        )}
        {changed && !deleted && !preview && !changed.binary && (
          <button class="toggle" aria-pressed={diffView} title="足した行を緑、消した行を赤で出す" onClick={() => setDiffView(!diffView)}>
            差分 <span class="plus">+{changed.added}</span> <span class="minus">−{changed.removed}</span>
          </button>
        )}
        {changed && changed.status !== "added" && !deleted && !preview && !changed.binary && diffView && (
          <button class="toggle" aria-pressed={diffSplit} title="差分を左右に分けて出す（左が変わる前、右が今）。もう一度押すと 1 列に戻る" onClick={() => setDiffSplit(!diffSplit)}>
            分割
          </button>
        )}
        {changed && changed.status !== "added" && !deleted && !preview && !changed.binary && diffView && <FoldToggle on={diffFold} onChange={setDiffFold} />}
        {!deleted && (
          <button
            class={`toggle read-toggle ${read ? "on" : ""}`}
            aria-pressed={read}
            title={read ? "読んだ印を外す" : "読み終えた印を付ける"}
            onClick={() => api.setRead(ws.id, path, !read)}
          >
            {read ? "✓ 読んだ" : "読んだ"}
          </button>
        )}
        {!deleted && !preview && <ConvertButtons path={path} />}
        {!deleted && <LearnMenu path={path} onWholeFile={() => setComposing(WHOLE_FILE)} />}
      </div>

      {!deleted && fileBarShown && <FileBar path={path} sum={sum} />}

      {find && !preview && (
        <FindBar
          query={find}
          onChange={setFind}
          count={matches.length}
          index={Math.min(findIndex, Math.max(matches.length - 1, 0))}
          error={findError}
          focusKey={findFocus}
          onMove={(step) => matches.length && setFindIndex((i) => (i + step + matches.length) % matches.length)}
          onClose={() => setFind(null)}
        />
      )}

      {!deleted && diffView && <SymbolChangesBar path={path} text={text} />}

      {showJa && <JaBar path={path} ja={ja} />}

      {annotationsShown && whole.map((t) => (
        <div class="inline-block" key={t.id}>
          <ThreadView thread={t} />
        </div>
      ))}
      {reviewTop.length > 0 && (
        <div class="lost-items review-top">
          <div class="lost-head">
            このファイルへの指摘（ファイル全体・今の行が分からないもの）（{reviewTop.length} 件）
          </div>
          {reviewTop.map((t) => (
            <div class="inline-block" key={t.id}>
              <ReviewThreadView thread={t} />
            </div>
          ))}
        </div>
      )}
      {annotationsShown && lost.threads.length + lost.notes.length > 0 && (
        <div class="lost-items">
          <div class="lost-head">コードが変わって、付いていた行が見つからない質問・メモ（{lost.threads.length + lost.notes.length} 件）</div>
          <LineItemsView items={lost} />
        </div>
      )}

      {/* ファイル全体の質問欄は、ファイル全体の質問・指摘・見つからない質問の下に出す */}
      {composing === WHOLE_FILE && (
        <div class="inline-block composer">
          <div class="composer-head">
            <span class="sub">ファイル全体に質問</span>
          </div>
          <QuestionForm
            key={composeInit?.n ?? 0}
            models={ws.models}
            autoFocus
            initialText={composeInit?.text}
            placeholder="例: このファイルは全体として何をしている？"
            draftKey={`ask-file:${path}`}
            onCancel={() => (setComposing(null), setComposeInit(null))}
            onSubmit={async (q, p) => {
              focusCard((await api.ask(ws.id, { question: q, path, model: p.model, length: p.length })).id);
              setComposing(null);
            }}
          />
        </div>
      )}
      {preview && isHtml ? (
        <HtmlPreview
          path={path}
          site={site}
          text={text}
          items={byPlace}
          composer={composing && composing.start > 0 ? renderComposer(composing) : null}
          onAsk={(r, q) => {
            if (r) return compose(r, "ask", q);
            setComposeInit({ mode: "ask", text: q, n: (composeInit?.n ?? 0) + 1 });
            setComposing(WHOLE_FILE);
            rootRef.current?.closest(".main")?.scrollTo({ top: 0 });
          }}
        />
      ) : preview ? (
        <MarkdownPreview
          path={path}
          text={text}
          selected={navLines}
          composing={composing && composing.start > 0 ? composing : null}
          composeInit={composeInit}
          onCompose={(r) => (setComposing(r), r ? pick(r) : setComposeInit(null))}
        />
      ) : (
        <div
          class={`code-body ${showJa ? "with-ja" : ""} ${split ? "split" : ""}`}
          ref={bodyRef}
          onClick={onBodyClick}
          onContextMenu={onContextMenu}
          onMouseDown={(e) => {
            // 左右に分けているとき、ドラッグで選べるのは押し始めた側だけにする（両側の文字が混ざらないように）
            if (split && e.button === 0) e.currentTarget.dataset.side = (e.target as HTMLElement).closest(".split-old") ? "old" : "new";
          }}
        >
          {!waiting && groups.map((g) => {
            const rows = named.slice(g.start - 1, g.end).map((h, k) => renderRow(h, g.start + k));
            // 全部たたんだまとまりは、訳も出さない（帯は、始まりのまとまりにだけ出る）
            const folded = foldOn && !rows.some((_, k) => !folding.hidden(g.start + k));
            return showJa && !folded ? (
              <div class="ja-row" key={g.start}>
                <div class="ja-code">{rows}</div>
                <div class="ja-text">
                  {/* 長いまとまりでも、説明が見えたままになるよう上に貼り付ける */}
                  <div class="ja-sticky" dangerouslySetInnerHTML={{ __html: g.ja ? jaHtml(g.ja) : "" }} />
                </div>
              </div>
            ) : (
              <Fragment key={g.start}>{rows}</Fragment>
            );
          })}
          {menu && <LineMenu path={path} at={menu} compose={compose} onClose={() => setMenu(null)} />}
          {hover.hover && <HoverPopup path={path} hover={hover.hover} lineOf={lineOf} onEnter={hover.keep} onLeave={hover.hideSoon} onDone={hover.close} />}
        </div>
      )}
    </div>
  );

  /** 消した行（after の行の後ろに出す）。data-line は付けない（行の番号を持たないため） */
  function renderRemoved(after: number) {
    const rows = diff?.removedAfter.get(after);
    if (!rows) return null;
    return rows.map((r, i) => {
      const reviews = reviewByRemoved.get(`${after}:${i}`);
      return (
        <Fragment key={`del-${after}-${i}`}>
          <div class={`line diff-del ${reviews ? "has-review" : ""}`} title="消した行">
            <span />
            <span class="ln">−</span>
            <code dangerouslySetInnerHTML={{ __html: r.html || " " }} />
          </div>
          {renderReviews(reviews)}
        </Fragment>
      );
    });
  }

  /** 左右に分けたときの左側（変わる前の行）。near は、ここを選んで質問したときに付ける今の行 */
  function renderOld(row: OldRow | null, n: number, near: number) {
    const del = row && diff?.removedAfter.get(row.after)?.[row.index];
    if (del)
      return (
        <div class={`split-old diff-del ${reviewByRemoved.has(`${row.after}:${row.index}`) ? "has-review" : ""}`} data-near={near} data-del="1" title="変わる前の行">
          <span class="ln">{row.old}</span>
          <code dangerouslySetInnerHTML={{ __html: del.html || " " }} />
        </div>
      );
    const old = split?.oldOf[n];
    if (!old || row) return <div class="split-old blank" />;
    return (
      <div class="split-old" data-near={near}>
        <span class="ln">{old}</span>
        <code dangerouslySetInnerHTML={{ __html: html[n - 1] || " " }} />
      </div>
    );
  }

  /** 左右に分けたときの、代わりの行の無い消した行（右は空ける） */
  function renderExtra(after: number) {
    return split?.extra.get(after)?.map((row) => (
      <Fragment key={`del-${row.after}-${row.index}`}>
        <div class="split-row">
          {renderOld(row, 0, Math.min(after + 1, lineCount))}
          <div class="split-blank" />
        </div>
        {renderReviews(reviewByRemoved.get(`${row.after}:${row.index}`))}
      </Fragment>
    ));
  }

  function renderComposer(range: Range) {
    return (
      <LineComposer
        key={composeInit?.n ?? 0}
        path={path}
        range={range}
        initialMode={composeInit?.mode}
        initialText={composeInit?.text}
        onDone={() => (setComposing(null), setComposeInit(null))}
      />
    );
  }

  function renderReviews(reviews: ReviewThread[] | undefined) {
    return reviews?.map((t) => (
      <div class="inline-block" key={t.id}>
        <ReviewThreadView thread={t} />
      </div>
    ));
  }

  function renderLine(h: string, n: number) {
    const items = byPlace.get(n);
    const reviews = reviewByLine.get(n);
    const diffClass = deleted ? "diff-del" : diff?.added.has(n) ? "diff-add" : "";
    const pair = split?.left.get(n) ?? null;
    const row = (
        <div data-line={n} class={`line ${inSel(n) ? "sel" : ""} ${inTour(n) ? "tourline" : ""} ${mark && n >= mark.start && n <= mark.end ? "navmark" : ""} ${items || reviews ? "has-thread" : ""} ${reviewMarked.has(n) ? "has-review" : ""} ${diffClass} ${importGroup.has(n) ? `imp-${importGroup.get(n)}` : ""}`}>
          <button
            class="add"
            disabled={deleted}
            title="この行に質問・メモ（行番号を押してから Shift + 行番号で範囲を選べる）"
            onClick={(e) => {
              // Shift なら、選んでいる行からこの行までに広げる（行番号と同じ）
              if (e.shiftKey) return onLineNumber(n, true);
              const r = selected && n >= selected.start && n <= selected.end ? selected : { start: n, end: n };
              setComposing(r);
              pick(r);
            }}
          >
            +
          </button>
          <span class="ln" onClick={(e) => onLineNumber(n, e.shiftKey)}>
            {n}
          </span>
          <code dangerouslySetInnerHTML={{ __html: markAddedWords(h, diff?.addedWords.get(n)) || " " }} />
        </div>
    );
    return (
      <Fragment key={n}>
        {split ? n === 1 && renderExtra(0) : renderRemoved(n - 1)}
        {split ? (
          <div class="split-row">
            {renderOld(pair, n, n)}
            {row}
          </div>
        ) : (
          row
        )}
        {pair && renderReviews(reviewByRemoved.get(`${pair.after}:${pair.index}`))}
        {composing && composing.start > 0 && composing.end === n && renderComposer(composing)}
        <LineItemsView items={items} />
        {renderReviews(reviews)}
        {split ? renderExtra(n) : n === lineCount && renderRemoved(n)}
      </Fragment>
    );
  }
}

/** HTML のプレビューの URL。.gitignore で外した HTML は、サーバーから鍵を受け取って作る（server/routes/site.ts） */
function useSiteUrl(path: string, on: boolean): { url: string; error: string } {
  const ws = useWorkspace();
  const ready = ws.files.length > 0;
  const listed = useMemo(() => on && ws.files.includes(path), [on, path, ws.files]);
  const [got, setGot] = useState({ path: "", url: "", error: "" });
  useEffect(() => {
    if (!on || !ready || listed) return;
    let alive = true;
    api
      .ignoredSiteUrl(ws.id, path)
      .then((url) => alive && setGot({ path, url, error: "" }))
      .catch((e) => alive && setGot({ path, url: "", error: `プレビューを出せませんでした: ${e.message}` }));
    return () => {
      alive = false;
    };
  }, [ws.id, path, on, ready, listed]);
  if (listed) return { url: api.siteUrl(ws.id, path), error: "" };
  return got.path === path ? got : { url: "", error: "" };
}
