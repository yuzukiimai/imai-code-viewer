// プロジェクトの画面。上の帯・左のサイドバー（ファイル・検索・質問）・右のコード。
// ファイルを開いていないときは、フォルダ全体への質問・コードツアー・用語集を出す。
// コードツアーの再生中は、右下に案内（TourPlayer）を浮かべる。
// 差分があれば（ブランチ・PR/MR）、左に「変更」タブを出す。上の帯の「⎇ ▾」で、ほかのブランチ・PR/MR を取り出して開く。
// ⌘P / Ctrl+P・⌘K / Ctrl+K で左のツリーの検索欄へ（ファイル名と、関数・型などの名前を探す）。⇧⌘F で「検索」タブ。⌘B / Ctrl+B で左を隠す。
// ⌥H / ⌥L（とマウスの戻る・進むのボタン）で、前に見ていた所へ戻る・進む。
// 右の本体はタブと分割（Panes.tsx）。⇧← / ⇧→ でとなりのタブへ。
// 左のタブは切り替えても消さずに隠すだけにする（ツリーの開き具合・検索の結果を残す）。
import { showReviewSection } from "../changes/ChangesPage.tsx";
import { canOpenReview, openReview } from "../changes/ReviewThreadView.tsx";
import { ChangesPage } from "../changes/ChangesPage.tsx";
import { UsageMeter } from "../learn/UsageMeter.tsx";
import { WalkPanel } from "../walk/WalkPanel.tsx";
import { JaBatchButton } from "../learn/JaBatchButton.tsx";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { focusCard } from "../../lib/focus-card.ts";
import { getLastWord, openSearch, REVEAL_DIR_EVENT, seedText, selectedText } from "../../lib/handoff.ts";
import { useStored } from "../../lib/stored.ts";
import { buildTermIndex } from "../../lib/term-links.ts";
import { canGoBack, canGoForward, navigate, resetHistory, type Route } from "../../app/route.ts";
import { MOD } from "../../lib/platform.ts";
import { BranchMenu } from "../changes/BranchMenu.tsx";
import { ChangesPanel } from "../changes/ChangesPanel.tsx";
import { FileTree } from "../files/FileTree.tsx";
import { useFeatures } from "../feature-scope/useFeatures.ts";
import { TourPlayer } from "../learn/TourPlayer.tsx";
import { PageQuestions } from "../threads/PageQuestions.tsx";
import { SelectionAsk } from "../threads/SelectionAsk.tsx";
import { useAnnotationsShown, useFileBarShown, useJaAllToggle } from "../viewer/preferences.ts";
import { parseGitDiffKey } from "../git/diff-rows.ts";
import { GitDiffView } from "../git/GitDiffView.tsx";
import { GitPanel } from "../git/GitPanel.tsx";
import { NavPanel } from "../nav/NavPanel.tsx";
import { focusTreeSearch } from "../files/tree-search.ts";
import { useNav } from "../nav/useNav.ts";
import { SearchPanel } from "../search/SearchPanel.tsx";
import { NoteList } from "../notes/NoteList.tsx";
import { ThreadList } from "../threads/ThreadList.tsx";
import { CodeView } from "../viewer/CodeView.tsx";
import { IMAGE_RE, ImageView } from "../viewer/ImageView.tsx";
import { gotoPdfThread, PDF_RE, PdfView } from "../viewer/PdfView.tsx";
import { WorkspaceContext, type TourPlay, type WorkspaceCtx } from "./context.ts";
import { ProjectHome } from "./ProjectHome.tsx";
import { ConvertView } from "../convert/ConvertView.tsx";
import { parseConvertKey } from "../../../shared/convert.ts";
import { Panes } from "./Panes.tsx";
import { liveShells } from "../terminal/shells.ts";
import { TermSlot } from "../terminal/TermSlot.tsx";
import { allPanes, isTerm, MDPREV, parseLayout, routeOfKey, TERM_EVENT, termId, termKeys, type TermChange } from "./panes.ts";
import { useProjectData } from "./useProjectData.ts";

type Tab = "files" | "walk" | "changes" | "git" | "search" | "refs" | "threads" | "notes";
// 並び（ファイル・検索・質問・メモ・参照）。「変更」は差分があるときだけ、ファイルの次に出す
const TABS: Record<Tab, string> = { files: "ファイル", walk: "たどる", changes: "変更", git: "Git", search: "検索", threads: "質問", notes: "メモ", refs: "参照" };

type ProjectRoute = Extract<Route, { page: "project" }>;

/** 前に見ていた所へ戻る。最初に開いたページでは何もしない（アプリの外へ出ないように） */
const goBack = () => canGoBack() && history.back();
/** 次に見ていた所へ進む。進む先が無ければ何もしない */
const goForward = () => canGoForward() && history.forward();

/** 左の欄のはじめの幅（境目のダブルクリックでも、この幅に戻す） */
const SIDE_DEFAULT = 320;

/** ⌘B のキーの受け口から、今の値を見るため（受け口は 1 度だけ付ける） */
const sideHiddenRef = { v: false };
const toggleShellRef = { v: () => {} };

const KEYS: [string, string][] = [
  [`${MOD}P`, "左のツリーの検索欄へ（ファイル名・関数や型の名前で探す）"],
  [`${MOD}K`, "同じ欄へ、選んだ文字・押した名前を入れて移る"],
  [`${MOD}F`, "ファイルの中を探す（選んだ文字・押した名前が入る）"],
  [`${MOD}G / ⇧${MOD}G`, "ファイルの中の次・前の当たり（F3 でも）"],
  [`⇧${MOD}F`, "フォルダ全体を探す（「検索」タブ）"],
  [`${MOD}B`, "左の欄を隠す・出す"],
  [`${MOD}J`, "ターミナルを出す・隠す（シェルは動いたまま。⌃` でも）"],
  ["⌥H / ⌥L", "戻る・進む（マウスの戻る・進むのボタンでも）"],
  ["⇧← / ⇧→", "となりのタブへ"],
  [`${MOD}+クリック`, "定義へ移る"],
  [`⇧${MOD}+クリック`, "使っている所の一覧"],
  ["行番号", "その行に質問・メモ（Shift + 行番号で範囲）"],
  ["Esc", "ホバー・光らせた名前・検索を閉じる"],
];

function KeyList({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onDown = (e: MouseEvent) => !(e.target as HTMLElement).closest(".keys-wrap") && onClose();
    addEventListener("keydown", onKey);
    addEventListener("mousedown", onDown);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("mousedown", onDown);
    };
  }, []);
  return (
    <div class="keys-pop">
      <table>
        <tbody>
          {KEYS.map(([k, v]) => (
            <tr key={k}>
              <td>
                <kbd>{k}</kbd>
              </td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}


/** 地図の画面（設計・機能の地図・処理の流れ）。大きいので、開いたときに初めて読み込む（ふだんの画面の読み込みを軽くする） */
type MapProps = { which: string };
let mapMod: Promise<{ MapView: (p: MapProps) => ComponentChildren }> | null = null;
function LazyMapView(props: MapProps) {
  const [View, setView] = useState<((p: MapProps) => ComponentChildren) | null>(null);
  useEffect(() => {
    mapMod ??= import("../feature-map/MapView.tsx");
    let alive = true;
    mapMod.then((m) => alive && setView(() => m.MapView));
    return () => {
      alive = false;
    };
  }, []);
  return View ? <View {...props} /> : <p class="empty sub">読み込んでいます…</p>;
}

/** ターミナル（xterm.js は大きいので、出したときに初めて読み込む） */
type DockProps = { /** 下の欄に出しているか */ bottom: boolean; /** ペインのタブにあるもの・そのうち手前に出ているもの（id） */ tabs: string[]; fronts: string[]; onHide: () => void; onMove: () => void };
let dockMod: Promise<{ TerminalDock: (p: DockProps) => ComponentChildren }> | null = null;
function LazyTerminalDock(props: DockProps) {
  const [Dock, setDock] = useState<((p: DockProps) => ComponentChildren) | null>(null);
  useEffect(() => {
    dockMod ??= import("../terminal/TerminalDock.tsx");
    let alive = true;
    dockMod.then((m) => alive && setDock(() => m.TerminalDock));
    return () => {
      alive = false;
    };
  }, []);
  return Dock ? <Dock {...props} /> : props.bottom ? <section class="term-dock term-loading sub">ターミナルを読み込んでいます…</section> : null;
}

/** 今の並びの、ターミナルのタブ（id）と、そのうち手前に出ているもの */
const readTermTabs = (raw: string | null): { tabs: string[]; fronts: string[] } => {
  if (!raw?.includes('"term:')) return { tabs: [], fronts: [] };
  const l = parseLayout(raw);
  return { tabs: termKeys(l).map(termId), fronts: allPanes(l).map((p) => p.active).filter(isTerm).map(termId) };
};

export function Workspace({ route }: { route: ProjectRoute }) {
  const data = useProjectData(route.id);
  const [tab, setTab] = useState<Tab>("files");
  // 開けるファイル。外したファイルは、ツリーに出しているときだけ入る
  const fileSet = useMemo(() => new Set([...data.files, ...data.ignored.files]), [data.files, data.ignored.files]);
  const dirSet = useMemo(() => new Set([...fileSet].flatMap((f) => f.split("/").slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join("/")))), [fileSet]);
  const changedFiles = useMemo(() => new Map((data.changes?.files ?? []).map((f) => [f.path, f])), [data.changes]);
  // タブの題: 取り出したものなら「#12 題」・ブランチ名、そうでなければフォルダの名前
  const co = data.project?.checkout;
  useEffect(() => {
    const name = co ? `${co.label}${co.kind === "request" && co.title ? ` ${co.title}` : ""}` : data.project?.name;
    document.title = name ? `${name} - imai-code-viewer` : "imai-code-viewer";
  }, [co?.label, co?.title, data.project?.name]);
  // 再生中のツアーは覚えておき、ページを読み直しても続ける
  const [tourPlay, setTourPlay] = useStored<TourPlay | null>(
    `icv.tourPlay.${route.id}`,
    (raw) => {
      try {
        const v = JSON.parse(raw ?? "null");
        return v && typeof v.id === "string" && Number.isInteger(v.step) ? v : null;
      } catch {
        return null;
      }
    },
    (v) => JSON.stringify(v),
  );
  const [cheatFocus, setCheatFocus] = useState<string | null>(null);
  const [termFocus, setTermFocus] = useState<WorkspaceCtx["termFocus"]>(null);
  const termIndex = useMemo(() => buildTermIndex(data.primer, data.glossary.entries), [data.primer, data.glossary.entries]);
  const [sideHidden, setSideHidden] = useStored("icv.sideHidden", (raw) => raw === "1", (v) => (v ? "1" : "0"));
  const [sideWidth, setSideWidth] = useStored("icv.sideWidth", (raw) => Math.min(800, Math.max(160, Number(raw) || SIDE_DEFAULT)));
  const [showKeys, setShowKeys] = useState(false);
  // ターミナル。下の欄（shellOpen）か、ペインのタブ（terms。並びが持つ）に出す。最後に選んだ場所を覚える
  const [shellOpen, setShellOpen] = useStored("icv.termOpen", (raw) => raw === "1", (v) => (v ? "1" : "0"));
  const [termPlace, setTermPlace] = useStored<"bottom" | "pane">("icv.termPlace", (raw) => (raw === "pane" ? "pane" : "bottom"));
  const [terms] = useStored(`icv.layout.${route.id}`, readTermTabs);
  const inPane = terms.tabs.length > 0;
  const atBottom = shellOpen && !inPane;
  const termShown = atBottom || terms.fronts.length > 0;
  const sendTerm = (c: TermChange) => window.dispatchEvent(new CustomEvent(TERM_EVENT, { detail: c }));
  const hideShells = () => (sendTerm({ type: "hide" }), setShellOpen(false));
  const toBottom = () => (setTermPlace("bottom"), sendTerm({ type: "hide" }), setShellOpen(true));
  const sayRef = useRef<(m: string) => void>(() => {});
  const toPanes = async (beside = false) => {
    try {
      sendTerm({ type: "show", ids: await liveShells(route.id), beside });
      setShellOpen(false);
    } catch (e) {
      sayRef.current(`ターミナルを開けませんでした: ${(e as Error).message}`);
    }
  };
  // ペインのタブの裏にいるなら、そのタブを手前に出す
  const toggleShell = () => void (termShown ? hideShells() : inPane || termPlace === "pane" ? toPanes() : setShellOpen(true));
  toggleShellRef.v = toggleShell;
  const [jaAll, toggleJaAll] = useJaAllToggle();
  const [fileBar, setFileBar] = useFileBarShown();
  const [annotations, setAnnotations] = useAnnotationsShown();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]");
      // ターミナルの中では、⌥H・⌥L は文字として渡していない（term-keys.ts）ので、ここで受ける
      if (e.altKey && !e.metaKey && !e.ctrlKey && (!typing || typing.closest(".term-view")) && (e.code === "KeyH" || e.code === "KeyL")) {
        e.preventDefault();
        if (e.code === "KeyH") goBack();
        else goForward();
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "f") {
        // ⇧⌘F: 「検索」タブを開き、選んだ文字か最後に押した名前を入れる
        e.preventDefault();
        const sel = selectedText();
        setTab("search");
        setSideHidden(false);
        openSearch(sel || getLastWord(), !sel);
      } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "b" && !typing) {
        // 入力欄の中では横取りしない
        e.preventDefault();
        setSideHidden(!sideHiddenRef.v);
      } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "p") {
        e.preventDefault(); // ブラウザの印刷を開かない
        setTab("files");
        setSideHidden(false);
        focusTreeSearch();
      } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setTab("files");
        setSideHidden(false);
        focusTreeSearch(seedText() || null);
      }
    };
    // マウスの戻る（3）・進む（4）のボタン
    const onMouse = (e: MouseEvent) => {
      if (e.button === 3 || e.button === 4) {
        e.preventDefault();
        if (e.button === 3) goBack();
        else goForward();
      }
    };
    // ⌘J（Mac 以外は Ctrl+J）・⌃`: ターミナルを出す・隠す（VS Code と同じ）。Mac の ⌃J はシェルの改行なので取らない。
    // ターミナルの中からでも効くよう、いちばん先（capture）で受け、ターミナル（xterm）には渡さない
    // （渡すと、ターミナルに文字が打たれてしまう）
    const onShellKey = (e: KeyboardEvent) => {
      const toggle =
        (e.ctrlKey && !e.metaKey && !e.altKey && (e.code === "Backquote" || e.key === "`")) ||
        ((MOD === "⌘" ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.shiftKey && !e.altKey && e.code === "KeyJ");
      if (!toggle) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) toggleShellRef.v();
    };
    // ⌘（Ctrl）を押している間は、コードの上を指の形にする
    const onMod = (e: KeyboardEvent) => document.body.classList.toggle("mod-down", e.metaKey || e.ctrlKey);
    const offMod = () => document.body.classList.remove("mod-down");
    addEventListener("keydown", onShellKey, true);
    addEventListener("keydown", onKey);
    addEventListener("keydown", onMod);
    addEventListener("keyup", onMod);
    addEventListener("blur", offMod);
    addEventListener("mouseup", onMouse);
    return () => {
      removeEventListener("keydown", onShellKey, true);
      removeEventListener("keydown", onKey);
      removeEventListener("keydown", onMod);
      removeEventListener("keyup", onMod);
      removeEventListener("blur", offMod);
      removeEventListener("mouseup", onMouse);
    };
  }, []);
  sideHiddenRef.v = sideHidden;

  // Markdown のフォルダへのリンク: 「ファイル」タブを出す（フォルダを開くのは FileTree がする）
  useEffect(() => {
    const show = () => (setTab("files"), setSideHidden(false));
    addEventListener(REVEAL_DIR_EVENT, show);
    return () => removeEventListener(REVEAL_DIR_EVENT, show);
  }, []);

  /** 左の幅を、境目をドラッグして変える */
  const startResize = (e: PointerEvent) => {
    e.preventDefault();
    const x0 = e.clientX;
    const w0 = sideWidth;
    let w = w0;
    const move = (m: PointerEvent) => {
      w = Math.min(Math.max(160, innerWidth - 320), Math.max(160, w0 + m.clientX - x0));
      document.documentElement.style.setProperty("--side", `${w}px`);
    };
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      document.body.classList.remove("resizing");
      setSideWidth(w);
    };
    document.body.classList.add("resizing");
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  };
  useEffect(() => {
    document.documentElement.style.setProperty("--side", `${sideWidth}px`);
  }, [sideWidth]);

  const openFile: WorkspaceCtx["openFile"] = (path, lines = null, opts = {}) => navigate({ page: "project", id: route.id, file: path, lines }, { replace: opts.replace });
  const openMap: WorkspaceCtx["openMap"] = (which) => navigate({ page: "project", id: route.id, file: null, lines: null, map: which });
  // 参照・呼び出し階層は左の「参照」タブに出す。左の欄を隠していたら出す
  const nav = useNav(route.id, openFile, () => (setTab("refs"), setSideHidden(false)));
  sayRef.current = nav.say;
  const features = useFeatures(route.id, data.filesVersion);
  const ctx: WorkspaceCtx = {
    ...data,
    ...features,
    id: route.id,
    fileSet,
    dirSet,
    changedFiles,
    openFile,
    openMap,
    nav,
    cheatFocus,
    openCheatSheet: (key) => {
      setCheatFocus(null);
      requestAnimationFrame(() => setCheatFocus(key));
      navigate({ page: "project", id: route.id, file: null, lines: null });
    },
    termIndex,
    termFocus,
    openTerm: (kind, id) => {
      setTermFocus(null);
      requestAnimationFrame(() => setTermFocus({ kind, id }));
      navigate({ page: "project", id: route.id, file: null, lines: null });
    },
    tourPlay,
    playTour: (p) => {
      setTourPlay(p);
      const s = p && data.tours.find((t) => t.id === p.id)?.steps?.[p.step];
      if (s) openFile(s.path, { start: s.startLine, end: s.endLine });
    },
  };

  // 説明の中の言葉（lib/term-links.ts のリンク）を押したら、前提知識・用語集のその項目を開く
  const openTermRef = useRef(ctx.openTerm);
  openTermRef.current = ctx.openTerm;
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const t = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(".termlink");
      if (!t) return;
      e.preventDefault();
      e.stopPropagation();
      const [kind, ...rest] = (t.dataset.term ?? "").split(":");
      openTermRef.current(kind === "glossary" ? "glossary" : "primer", rest.join(":"));
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  if (data.error) {
    return (
      <main class="picker">
        <p class="error">{data.error}</p>
        <button onClick={() => navigate({ page: "picker" })}>フォルダを選び直す</button>
      </main>
    );
  }

  // タブの数は、解決したものも含めた全部（利用者に確かめて決めた）
  const openNotes = data.notes.length;
  // 取り出した PR/MR・ブランチは、ブランチから切り離してあるので、コミットできない
  const hasGit = !!data.project?.isGit && !data.project.checkout;
  // 両方に出るファイルは 1 つと数える
  const gitCount = new Set(data.git?.files.map((f) => f.path)).size;

  return (
    <WorkspaceContext.Provider value={ctx}>
      {/* ほかのブランチ・PR/MR を見ているときは、帯に橙の線を引く（既定のブランチではないことが一目で分かるように） */}
      <div class={`ws ${sideHidden ? "side-hidden" : ""} ${data.changes ? "branchmode" : ""}`}>
        <header class="topbar">
          {/* 題を押すと、フォルダのトップへ */}
          <strong
            class="brand"
            role="link"
            tabIndex={0}
            title="フォルダのトップへ"
            style={{ cursor: "pointer" }}
            onClick={() => navigate({ page: "project", id: route.id, file: null, lines: null })}
            onKeyDown={(e) => e.key === "Enter" && navigate({ page: "project", id: route.id, file: null, lines: null })}
          >
            Imai-Code-Viewer
          </strong>
          <button class="icon-btn" onClick={() => navigate({ page: "picker" })} title="フォルダを選ぶ画面へ" aria-label="フォルダを選ぶ画面へ">
            <svg class="folder-ico" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2.2h8.4A1.5 1.5 0 0 1 21 8.7v9.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" />
            </svg>
          </button>
          <span class="history-btns">
            <button class="icon-btn hist-arrow" onClick={goBack} disabled={!canGoBack()} title="戻る（⌥H・マウスの戻るボタン）" aria-label="戻る">
              ‹
            </button>
            <button class="icon-btn hist-arrow" onClick={goForward} disabled={!canGoForward()} title="進む（⌥L・マウスの進むボタン）" aria-label="進む">
              ›
            </button>
            <button class="icon-btn" onClick={resetHistory} title="戻る・進むの履歴をリセットする（今の画面から始める）" aria-label="戻る・進むをリセット">
              ↺
            </button>
          </span>
          <button class="icon-btn" aria-pressed={!sideHidden} onClick={() => setSideHidden(!sideHidden)} title={`左の欄を${sideHidden ? "出す" : "隠す"}（${MOD}B）`}>
            ☰
          </button>
          <BranchMenu />
          <span class="spacer" />
          {nav.flash && <span class="flash">{nav.flash}</span>}
          <UsageMeter />
          <button class="link" title="フォルダのトップ（全体への質問・コードツアー・用語集・前提知識・早見表・まとめて日本語化・設定）を開く" onClick={() => navigate({ page: "project", id: route.id, file: null, lines: null })}>
            トップ
          </button>
          <button class="link" title="設計の考え方・フォルダの役割・URL・テーブル・画面・機能の一覧" onClick={() => openMap("overview")}>
            設計
          </button>
          <JaBatchButton />
          {data.changes && (
            <button class="link" onClick={() => openMap("changes")} title="このブランチ・PR/MR で、比べる元から何が変わったか">
              変更
            </button>
          )}
          <button class="toggle" aria-pressed={annotations} onClick={() => setAnnotations(!annotations)} title="すべてのファイルで、行の下の質問・メモを出す・隠す（隠しても行番号の色は残る。一覧から選ぶ・送ると出す）">
            質問・メモ {annotations ? "オン" : "オフ"}
          </button>
          <button class="toggle" aria-pressed={fileBar} onClick={() => setFileBar(!fileBar)} title="すべてのファイルで、コードの上の「このファイル」の帯を出す・隠す">
            このファイル {fileBar ? "オン" : "オフ"}
          </button>
          <button
            class="toggle"
            aria-pressed={jaAll}
            onClick={toggleJaAll}
            title="すべてのファイルで、コードの右に日本語訳を出す・隠す（ファイルの上の「日本語」は、そのファイルだけ）"
          >
            日本語訳 {jaAll ? "オン" : "オフ"}
          </button>
          <button class="toggle" aria-pressed={termShown} onClick={toggleShell} title={`ターミナル（このフォルダで、ふだんのシェル）を出す・隠す（${MOD}J）。隠してもシェルは動いたまま`}>
            ターミナル {termShown ? "オン" : "オフ"}
          </button>
          <span class="keys-wrap">
            <button class="link" aria-expanded={showKeys} onClick={() => setShowKeys(!showKeys)} title="キーボードの操作の一覧">
              キー操作
            </button>
            {showKeys && <KeyList onClose={() => setShowKeys(false)} />}
          </span>
        </header>
        <aside class="side">
          <nav class="tabs">
            {(Object.keys(TABS) as Tab[]).filter((k) => (k !== "changes" || data.changes) && (k !== "git" || hasGit)).map((k) => (
              <button key={k} aria-selected={tab === k} onClick={() => setTab(k)}>
                {TABS[k]}
                {k === "notes" && openNotes > 0 && <small> {openNotes}</small>}
                {k === "git" && gitCount > 0 && <small> {gitCount}</small>}
                {k === "changes" && data.changes && <small> {data.changes.files.length}</small>}
              </button>
            ))}
          </nav>
          <div class="side-body">
            <div class="side-pane" hidden={tab !== "files"}>
              <FileTree current={route.file} />
            </div>
            <div class="side-pane" hidden={tab !== "walk"}>
              {tab === "walk" && <WalkPanel current={route.file} />}
            </div>
            {data.changes && (
              <div class="side-pane" hidden={tab !== "changes"}>
                <ChangesPanel current={route.file} />
              </div>
            )}
            {hasGit && (
              <div class="side-pane" hidden={tab !== "git"}>
                <GitPanel current={route.map ?? null} />
              </div>
            )}
            <div class="side-pane" hidden={tab !== "search"}>
              <SearchPanel />
            </div>
            <div class="side-pane" hidden={tab !== "notes"}>
              <NoteList />
            </div>
            <div class="side-pane" hidden={tab !== "refs"}>
              <NavPanel />
            </div>
            <div class="side-pane" hidden={tab !== "threads"}>
              <ThreadList
                onPick={(t) => {
                  // PR/MR の指摘への質問は、コードの、その指摘の付いている所へ。開けないもの（全体へのコメントなど）は「変更」タブへ
                  const rv = data.review?.threads.find((r) => data.reviewQuestions.get(r.id)?.includes(t));
                  if (rv && canOpenReview(ctx, rv) && !/\.html?$/i.test(rv.path!)) {
                    openReview(ctx, rv);
                    focusCard(t.id);
                    return;
                  }
                  if (rv) showReviewSection(rv);
                  if (t.path) {
                    ctx.openFile(t.path, t.startLine ? { start: t.startLine, end: t.endLine ?? t.startLine } : null);
                    // PDF は、質問のページ（選んで聞いたなら、その文）へ移る
                    if (PDF_RE.test(t.path)) gotoPdfThread(t.path, t.id);
                  }
                  else if (t.page === "changes") ctx.openMap("changes");
                  else if (t.page === "map") navigate({ page: "project", id: route.id, file: null, lines: null, map: t.ref || "overview" });
                  else {
                    // 全体への質問は、トップの「全体への質問」を開いて出す
                    // 段落への質問は、その切り替えを開く
                    localStorage.setItem("icv.homeSection", t.page === "home" && t.sec && t.ref ? t.ref : "ask");
                    window.dispatchEvent(new CustomEvent("icv-stored", { detail: "icv.homeSection" }));
                    navigate({ page: "project", id: route.id, file: null, lines: null });
                  }
                  focusCard(t.id);
                }}
              />
            </div>
          </div>
          <div class="side-resize" onMouseDown={(e) => e.preventDefault()} onPointerDown={startResize} onDblClick={() => setSideWidth(SIDE_DEFAULT)} title="ドラッグで幅を変える（ダブルクリックで元の幅）" />
        </aside>
        <div class="main-col">
        <Panes
          route={route}
          onTermDown={toBottom}
          render={(key, lines, md, mdBeside) => {
            if (isTerm(key)) return <TermSlot key={key} id={termId(key)} />;
            if (key === MDPREV) return md ? <CodeView key={`md:${md}`} path={md} lines={null} forcePreview /> : <p class="pane-empty">.md のファイルを開くと、ここにプレビューを出します。</p>;
            const r = routeOfKey(key);
            if (r.map === "changes") return <ChangesPage />;
            const gd = r.map ? parseGitDiffKey(r.map) : null;
            if (gd) return <GitDiffView key={r.map} path={gd.path} staged={gd.staged} />;
            const conv = r.map ? parseConvertKey(r.map) : null;
            if (conv) return <ConvertView key={r.map} kind={conv.kind} path={conv.path} />;
            if (r.map) return <LazyMapView key={r.map} which={r.map} />;
            if (r.file && PDF_RE.test(r.file)) return <PdfView key={r.file} path={r.file} />;
            if (r.file) return IMAGE_RE.test(r.file) ? <ImageView path={r.file} /> : <CodeView key={r.file} path={r.file} lines={lines} forceCode={mdBeside} />;
            return <ProjectHome />;
          }}
        />
        {(atBottom || inPane) && <LazyTerminalDock bottom={atBottom} tabs={terms.tabs} fronts={terms.fronts} onHide={hideShells} onMove={() => (setTermPlace("pane"), toPanes(true))} />}
        </div>
      </div>
      <TourPlayer />
      <SelectionAsk />
      <PageQuestions />
    </WorkspaceContext.Provider>
  );
}
