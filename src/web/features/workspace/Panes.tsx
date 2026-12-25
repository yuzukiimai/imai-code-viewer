// 右の本体を、タブと分割（ペイン）で出す。並びの計算は panes.ts。
// - URL は、選んでいるペインの、選んでいるタブを表す。ファイルを開く・戻る・進むは、選んでいるペインで動く
// - ほかのペインを押すと、そのペインを選ぶ（URL もそのタブに変わる）
// - タブ: 開いただけのタブは仮（斜体）。ほかを開くと入れ替わる。ダブルクリックで残す。中ボタンか × で閉じる。右クリックでメニュー
// - タブはドラッグで並べ替え・ほかのペインへ移せる。ペインの右端・下端に落とすと、分けて開く
// - ⇧← / ⇧→ で、となりのタブへ。境目のドラッグで幅・高さを変える（ダブルクリックで半分ずつ）
// - ターミナルもタブにできる（1 つのシェルが 1 つのタブ）。分けると、隣に新しいシェルを開く。タブを閉じるとシェルも終わる（⌘J でしまうなら動いたまま）。
//   ターミナルを出しているペインは選ばない（panes.ts の settle）
// - 並びはプロジェクトごとにブラウザに覚える（icv.layout.<id>）。スクロールの位置は scroll-memory.ts が覚える
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { CONVERT_LABEL, CONVERT_SHORT, convertedName, parseConvertKey } from "../../../shared/convert.ts";
import { navigate, sameRouteListeners, type Route } from "../../app/route.ts";
import { WROTE_EVENT } from "../../api/client.ts";
import { MOD } from "../../lib/platform.ts";
import { useStored } from "../../lib/stored.ts";
import { parseGitDiffKey } from "../git/diff-rows.ts";
import { FileIcon } from "../files/FileIcon.tsx";
import { useWorkspace } from "./context.ts";
import { activeKey, endShells, focusShell, openShell } from "../terminal/shells.ts";
import { startDrag } from "../../lib/drag.ts";
import { useScrollMemory } from "../viewer/scroll-memory.ts";
import { PaneContext } from "./pane-context.ts";
import {
  allPanes,
  closePane,
  closeTabs,
  focused,
  focusPane,
  HOME,
  keyOfRoute,
  MAX_PANES,
  MDPREV,
  moveTab,
  neighborTab,
  openTab,
  paneOf,
  parseLayout,
  pinTab,
  openBeside,
  OPEN_BESIDE_EVENT,
  OPEN_KEY_BESIDE_EVENT,
  closable,
  CHANGES,
  ensureTab,
  MDSIDE_EVENT,
  PIN_EVENT,
  clampFrac,
  resizeCols,
  resizeRows,
  routeOfKey,
  settle,
  dropTerms,
  hideTerms,
  isTerm,
  placeTerm,
  renameTerm,
  showTerms,
  split,
  TERM_EVENT,
  TERM_NAME_KEY,
  termId,
  termKey,
  termKeys,
  type TermChange,
  unsplit,
  type Layout,
  type Pane,
} from "./panes.ts";

type ProjectRoute = Extract<Route, { page: "project" }>;
type Lines = ProjectRoute["lines"];

const MAP_NAMES: Record<string, string> = { changes: "変更", overview: "設計", all: "機能の地図（全部）", join: "つないだ地図", "join-lite": "つないだ地図（入口の線なし）" };
const base = (p: string) => p.slice(p.lastIndexOf("/") + 1);

/** 開いただけなら、次に開いたものと入れ替わるタブか */
const isPreview = (k: string) => k.startsWith("file:") || k.startsWith("map:git:");

/** ドラッグ中のタブ（dragover では dataTransfer の中身を読めないので、ここに置く） */
let dragging: { pane: string; key: string } | null = null;

type Menu = { x: number; y: number; pane: string; key: string };

export function Panes({ route, render, onTermDown }: { route: ProjectRoute; /** ターミナルを下の欄に移す */ onTermDown: () => void; render: (key: string, lines: Lines, md: string | null, mdBeside: boolean) => ComponentChildren }) {
  const ws = useWorkspace();
  const [stored, setStored] = useStored<Layout>(`icv.layout.${route.id}`, parseLayout, (v) => JSON.stringify(v));
  const ref = useRef(stored);
  ref.current = stored;
  /** 1 度だけ付けるキーの受け口からも、今のプロジェクトの保存先に書くため */
  const save = useRef(setStored);
  save.current = setStored;
  const idRef = useRef(route.id);
  idRef.current = route.id;
  /** 今の並びが表している URL のタブ。URL がこれと違えば、選んでいるペインで開く */
  const synced = useRef<string | null>(null);
  const routeKey = keyOfRoute(route);
  const routeRef = useRef(routeKey);
  routeRef.current = routeKey;
  /** ターミナルのタブの名前（シェルの名前。TerminalDock.tsx が覚えさせる） */
  const [termName] = useStored(TERM_NAME_KEY, (raw) => raw || "zsh");
  const [menu, setMenu] = useState<Menu | null>(null);
  const [drag, setDrag] = useState(false);

  /** keepShells: 並びから外れたターミナルのシェルを、終わらせずに残す（⌘J でしまうとき） */
  const update = (fn: (l: Layout) => Layout, push = false, keepShells = false) => {
    const changed = fn(ref.current);
    if (changed === ref.current) return;
    const next = settle(ref.current, changed);
    const left = new Set(termKeys(next));
    if (!keepShells) endShells(termKeys(ref.current).filter((k) => !left.has(k)).map(termId));
    ref.current = next;
    save.current(next);
    // 選んでいるペインのタブを URL にする（Markdown のプレビュー・ターミナルのタブは URL にしない）
    const k = focused(next).active ?? HOME;
    if (k === MDPREV || isTerm(k)) return;
    synced.current = k;
    if (k !== routeRef.current) navigate({ page: "project", id: idRef.current, ...routeOfKey(k), lines: null }, { replace: !push });
  };

  const seenLines = useRef(route.lines ? `${route.lines.start}-${route.lines.end}` : "");
  // URL が変わったら（ファイルを開いた・戻る・進む）、選んでいるペインで開く。
  // 仮のタブにするのはファイルと git の差分だけ（地図・トップなどは残す）
  useEffect(() => {
    // ターミナルを手前に出していると、URL はその前のファイルのまま。同じファイルの行を開いたときは、行だけが変わる
    const lines = route.lines ? `${route.lines.start}-${route.lines.end}` : "";
    const moved = lines !== "" && lines !== seenLines.current;
    seenLines.current = lines;
    if (routeKey === synced.current && !(moved && isTerm(focused(ref.current).active))) return;
    synced.current = routeKey;
    const next = openTab(ref.current, routeKey, { pin: !isPreview(routeKey) });
    ref.current = next;
    save.current(next);
  }, [routeKey, route.lines?.start, route.lines?.end]);

  // 今と同じ URL を開こうとしたとき（タブを全部閉じたあとの「トップ」・題、プレビューのペインを選んでいるときなど）、
  // 選んでいるペインにそのタブが無ければ開く
  useEffect(() => {
    const again = () => {
      const k = routeRef.current;
      if (focused(ref.current).active === k) return;
      synced.current = k;
      const next = openTab(ref.current, k, { pin: !isPreview(k) });
      ref.current = next;
      save.current(next);
    };
    sameRouteListeners.add(again);
    return () => void sameRouteListeners.delete(again);
  }, []);

  // 仮のタブで質問・メモを書いたら、そのタブを残す（次に開いたファイルと入れ替わって見えなくならないように）。
  // ツリーで同じファイルをもう一度押したときも残す（PIN_EVENT）
  useEffect(() => {
    const onWrote = (e: Event) => {
      const path = (e as CustomEvent<string | null>).detail;
      const f = focused(ref.current);
      const key = path ? `file:${path}` : f.active;
      if (!key) return;
      let next = ref.current;
      for (const p of allPanes(next)) if (p.preview === key) next = pinTab(next, p.id, key);
      if (next !== ref.current) (ref.current = next), save.current(next);
    };
    addEventListener(WROTE_EVENT, onWrote);
    addEventListener(PIN_EVENT, onWrote);
    return () => (removeEventListener(WROTE_EVENT, onWrote), removeEventListener(PIN_EVENT, onWrote));
  }, []);

  // ブランチ・PR/MR を見ているときは、「変更」タブをいつも置いておく（前に閉じていても、開き直したら戻す）。
  // 初めて開いたときは「変更」から始める
  const fresh = useRef(localStorage.getItem(`icv.layout.${route.id}`) === null);
  const hasChanges = !!ws.changes;
  useEffect(() => {
    if (!hasChanges) return;
    const first = fresh.current;
    fresh.current = false;
    if (first && routeRef.current === HOME) {
      navigate({ page: "project", id: idRef.current, ...routeOfKey(CHANGES), lines: null }, { replace: true });
      return;
    }
    const next = ensureTab(ref.current, CHANGES);
    if (next !== ref.current) (ref.current = next), save.current(next);
  }, [hasChanges]);

  // 見出しの「横にプレビュー」: 出ていればしまい、無ければ選んでいるペインの右に出す
  useEffect(() => {
    const on = () =>
      update((x) => {
        const side = allPanes(x).find((p) => p.active === MDPREV);
        if (side) return closePane(x, side.id);
        if (allPanes(x).length >= MAX_PANES) return x;
        return { ...split(x, x.focus, "right", MDPREV), focus: x.focus };
      });
    addEventListener(MDSIDE_EVENT, on);
    return () => removeEventListener(MDSIDE_EVENT, on);
  }, []);

  // 関係する文書などを、右のペインで開く
  useEffect(() => {
    const on = (e: Event) => update((l) => openBeside(l, `file:${(e as CustomEvent<string>).detail}`), true);
    addEventListener(OPEN_BESIDE_EVENT, on);
    return () => removeEventListener(OPEN_BESIDE_EVENT, on);
  }, []);
  useEffect(() => {
    const on = (e: Event) => update((l) => openBeside(l, (e as CustomEvent<string>).detail), true);
    addEventListener(OPEN_KEY_BESIDE_EVENT, on);
    return () => removeEventListener(OPEN_KEY_BESIDE_EVENT, on);
  }, []);

  // ターミナルを出す・しまう（⌘J・上の帯のボタン・「ペインへ」「下へ」。Workspace.tsx）。無くなったものを外す（TerminalDock.tsx）
  useEffect(() => {
    const on = (e: Event) => {
      const c = (e as CustomEvent<TermChange>).detail;
      if (c.type === "hide") return update(hideTerms, false, true);
      if (c.type === "show") {
        update((l) => showTerms(l, c.ids, c.beside), false, true);
        // 出ているものを選ぶ（選んでいたものがタブの裏なら、手前のもの）
        const front = allPanes(ref.current).map((p) => p.active).filter(isTerm).map(termId);
        const cur = localStorage.getItem(activeKey(idRef.current)) ?? "";
        const id = front.includes(cur) ? cur : front[0];
        if (id) focusShell(idRef.current, id);
        return;
      }
      update((l) => dropTerms(c.rename ? renameTerm(l, ...c.rename) : l, c.drop.map(termKey)), false, true);
    };
    addEventListener(TERM_EVENT, on);
    return () => removeEventListener(TERM_EVENT, on);
  }, []);

  // ⇧← / ⇧→ で、となりのタブへ
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
      const k = neighborTab(ref.current, e.key === "ArrowLeft" ? -1 : 1);
      if (!k) return;
      e.preventDefault();
      update((l) => select(l, l.focus, k), true);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  // タブのドラッグの終わり。落とす場所の層（.pane-drop）が残ると、ペインを覆って何も押せなくなるので、何重にも消す:
  // - dragend・drop（いちばん先の capture で受ける。落とした所で止められても届くように。drop は処理の後に消す）
  // - 落とした所の処理の中でも消す（dropOn・dropSplit。タブが別のペインへ移ると、元のタブからの dragend は画面に届かない）
  // - ドラッグの間はマウスの動きが来ないので、マウスが動いたら、もう終わっている。Esc でも消す
  useEffect(() => {
    const end = () => (dragging = null, setDrag(false));
    // drop は、落とした所の処理（dropOn・dropSplit）が dragging を使い終わってから消す
    const dropped = () => setTimeout(end, 0);
    const key = (e: KeyboardEvent) => e.key === "Escape" && end();
    addEventListener("dragend", end, true);
    addEventListener("drop", dropped, true);
    addEventListener("keydown", key);
    return () => (removeEventListener("dragend", end, true), removeEventListener("drop", dropped, true), removeEventListener("keydown", key));
  }, []);
  useEffect(() => {
    if (!drag) return;
    const end = () => (dragging = null, setDrag(false));
    addEventListener("mousemove", end);
    addEventListener("pointerdown", end);
    return () => (removeEventListener("mousemove", end), removeEventListener("pointerdown", end));
  }, [drag]);

  const l = stored;
  const multi = allPanes(l).length > 1;
  /** 横に Markdown のプレビューを出しているか。出していれば、ほかのペインの .md はコードで見せる（VS Code と同じ） */
  const mdBeside = allPanes(l).some((p) => p.active === MDPREV);
  const label = (k: string) => {
    // 名前（トップ・流れ: GET /x・画面の流れ: /x・地図: ワーカー X）
    if (k === HOME) return "トップ";
    if (k === MDPREV) return l.mdFollow ? `プレビュー: ${base(l.mdFollow)}` : "プレビュー";
    if (isTerm(k)) return termName;
    const { file, map } = routeOfKey(k);
    if (file) return base(file);
    const gd = parseGitDiffKey(map!);
    if (gd) return `${base(gd.path)}（${gd.staged ? "ステージ済み" : "変更"}）`;
    const conv = parseConvertKey(map!);
    if (conv) return `${CONVERT_SHORT[conv.kind]}: ${base(convertedName(conv.path, conv.kind))}`;
    if (map!.startsWith("flow:SCREEN ")) return `画面の流れ: ${map!.slice(12)}`;
    if (map!.startsWith("flow:")) return `流れ: ${map!.slice(5)}`;
    const f = ws.featureList?.find((x) => x.id === map);
    return MAP_NAMES[map!] ?? `地図: ${f ? `${f.kindLabel} ${f.name}` : map}`;
  };
  const title = (k: string) => {
    if (k.startsWith("file:")) return k.slice(5);
    if (k === MDPREV) return "最後に開いた .md のプレビュー（開く .md を追う）";
    if (isTerm(k)) return `ターミナル（閉じるとシェルも終わる。${MOD}J なら、動かしたまましまう）`;
    const conv = k.startsWith("map:") ? parseConvertKey(k.slice(4)) : null;
    return conv ? `${conv.path} を${CONVERT_LABEL[conv.kind]}にしたもの` : label(k);
  };

  /** ターミナルのタブを移したら、続けて打てるようにする（つかんだときに、入力の行き先が外れるため） */
  const moved = (key: string) => isTerm(key) && focusShell(idRef.current, termId(key));

  /** タブに落としたとき（その前に入れる）・タブの帯に落としたとき（最後に入れる） */
  const dropOn = (pane: string, index?: number) => (e: DragEvent) => {
    if (!dragging) return;
    e.preventDefault();
    e.stopPropagation();
    const d = dragging;
    dragging = null;
    setDrag(false);
    update((x) => (paneOf(x, d.pane)?.tabs.includes(d.key) ? moveTab(x, d.pane, d.key, pane, index) : x), true);
    moved(d.key);
  };
  /** ペインの右端・下端に落としたら、分けて開く */
  const dropSplit = (pane: string, dir: "left" | "right" | "up" | "down") => (e: DragEvent) => {
    if (!dragging) return;
    e.preventDefault();
    e.stopPropagation();
    const d = dragging;
    dragging = null;
    setDrag(false);
    const from = paneOf(ref.current, d.pane);
    if (d.pane === pane && from?.tabs.length === 1) return;
    update((x) => {
      const y = split(x, pane, dir, d.key);
      return y === x ? x : { ...closeTabs(y, d.pane, [d.key]), focus: y.focus };
    }, true);
    moved(d.key);
  };

  /** シェルを開いて、そのペインの隣（dir）か、同じペインのタブ（null）に出す */
  const addShell = async (pane: string, dir: "right" | "down" | null) => {
    try {
      const { id } = await openShell(idRef.current);
      update((x) => placeTerm(x, id, pane, dir));
      focusShell(idRef.current, id);
    } catch (e) {
      ws.nav.say(`ターミナルを開けませんでした: ${(e as Error).message}`);
    }
  };

  /** 境目のドラッグ。mousedown も止め、入力中の欄（ターミナルなど）から入力の行き先を外さない */
  const startResize = (e: PointerEvent, apply: (frac: number) => (l: Layout) => Layout, axis: "x" | "y") => {
    const bar = e.currentTarget as HTMLElement;
    const a = (bar.previousElementSibling as HTMLElement).getBoundingClientRect();
    const b = (bar.nextElementSibling as HTMLElement).getBoundingClientRect();
    const els = [bar.previousElementSibling, bar.nextElementSibling] as HTMLElement[];
    const sum = els.reduce((n, el) => n + Number(el.style.flexGrow), 0);
    let frac: number | null = null;
    // 動かしている間は見た目だけを変え、離したときに 1 回だけ覚える（動くたびに全部を描き直すと、長いファイルで引っかかる）
    const move = (m: PointerEvent) => {
      frac = clampFrac(axis === "x" ? (m.clientX - a.left) / (b.right - a.left) : (m.clientY - a.top) / (b.bottom - a.top));
      els[0]!.style.flexGrow = String(sum * frac);
      els[1]!.style.flexGrow = String(sum * (1 - frac));
    };
    startDrag(e, axis, move, () => frac !== null && update(apply(frac)));
  };

  const paneView = (p: Pane) => {
    const isFocus = p.id === l.focus;
    const active = p.active;
    // ターミナルを出しているペインの ◫・⊟ は、ファイルと同じく「同じもの」を隣に出す: 新しいシェルを開く
    const term = isTerm(active);
    const full = allPanes(l).length >= MAX_PANES;
    const splitTo = (dir: "right" | "down") => (term ? addShell(p.id, dir) : update((x) => split(x, p.id, dir)));
    const activeMd = active?.startsWith("file:") && /\.(md|markdown)$/i.test(active);
    return (
      <div key={p.id} class={`pane ${isFocus && multi ? "focused" : ""}`} style={{ flex: `${p.h} 1 0` }} onPointerDownCapture={() => !(multi && isTerm(active)) && update((x) => focusPane(x, p.id))}>
        <div class="pane-tabs" onDragOver={(e) => dragging && e.preventDefault()} onDrop={dropOn(p.id)}>
          <div class="pane-tablist" role="tablist">
            {p.tabs.map((k, i) => (
              <div
                key={k}
                role="tab"
                aria-selected={k === active}
                class={`ptab ${k === p.preview ? "preview" : ""}`}
                title={title(k)}
                draggable
                onDragStart={(e) => {
                  dragging = { pane: p.id, key: k };
                  e.dataTransfer?.setData("text/plain", title(k));
                  // 出すのは次のコマ（今出すと、ドラッグの絵に層が写る）。その前に終わっていたら出さない
                  requestAnimationFrame(() => dragging && setDrag(true));
                }}
                onDragOver={(e) => dragging && e.preventDefault()}
                onDrop={dropOn(p.id, i)}
                onClick={() => (update((x) => select(x, p.id, k), true), moved(k))}
                onDblClick={() => update((x) => pinTab(x, p.id, k))}
                onAuxClick={(e) => e.button === 1 && (e.preventDefault(), update((x) => closeTabs(x, p.id, [k])))}
                onContextMenu={(e) => (e.preventDefault(), setMenu({ x: e.clientX, y: e.clientY, pane: p.id, key: k }))}
              >
                {k.startsWith("file:") && <FileIcon path={k.slice(5)} />}
                {k.startsWith("map:git:") && <FileIcon path={parseGitDiffKey(k.slice(4))?.path ?? ""} />}
                {k.startsWith("map:conv:") && <ConvIcon k={k} />}
                <span class="ptab-name">{label(k)}</span>
                <button
                  class="ptab-x"
                  aria-label="閉じる"
                  title={isTerm(k) ? "閉じる（シェルも終わる）" : "閉じる（中ボタンでも）"}
                  onClick={(e) => (e.stopPropagation(), update((x) => closeTabs(x, p.id, [k])))}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <span class="pane-btns">
            {term && (
              <>
                <button class="term-move" title="ターミナルを全部、画面の下の欄に移す" onClick={onTermDown}>
                  下へ
                </button>
                <button class="icon-btn" title={`${termName} をもう 1 つ、このペインのタブで開く`} aria-label="ターミナルを開く" onClick={() => addShell(p.id, null)}>
                  ＋
                </button>
              </>
            )}
            {activeMd && (
              <button class="icon-btn" title="この .md のプレビューを右に出す（あとから開いた .md も追う）" onClick={() => update((x) => ({ ...split(x, p.id, "right", MDPREV), focus: x.focus }))} disabled={allPanes(l).length >= MAX_PANES}>
                MD
              </button>
            )}
            <button class="icon-btn" title={term ? `右に分けて、${termName} をもう 1 つ開く` : "右に分ける"} aria-label="右に分ける" disabled={full} onClick={() => splitTo("right")}>
              ◫
            </button>
            <button class="icon-btn" title={term ? `下に分けて、${termName} をもう 1 つ開く` : "下に分ける"} aria-label="下に分ける" disabled={full} onClick={() => splitTo("down")}>
              ⊟
            </button>
            {multi && (
              <button class="icon-btn" title="分けるのをやめる（タブを 1 つにまとめる）" aria-label="分けるのをやめる" onClick={() => update(unsplit)}>
                ▢
              </button>
            )}
            <button class="icon-btn" title={multi ? "このペインを閉じる" : "タブを全部閉じる"} aria-label={multi ? "このペインを閉じる" : "タブを全部閉じる"} onClick={() => update((x) => (multi ? closePane(x, p.id) : closeTabs(x, p.id, [...p.tabs])))}>
              ✕
            </button>
          </span>
        </div>
        <PaneContext.Provider value={{ id: p.id, focused: isFocus }}>
          <PaneBody tab={active} toLine={!!(isFocus && active === routeKey && route.lines)}>
            {active ? render(active, isFocus && active === routeKey ? route.lines : null, l.mdFollow, mdBeside) : <p class="pane-empty">タブがありません。左のファイルを押すと、ここで開きます。</p>}
            {drag && (
              <div class="pane-drop">
                <div class="pd-center" onDragOver={(e) => e.preventDefault()} onDrop={dropOn(p.id)} />
                <div class="pd-left" title="左に分けて開く" onDragOver={(e) => e.preventDefault()} onDrop={dropSplit(p.id, "left")} />
                <div class="pd-right" title="右に分けて開く" onDragOver={(e) => e.preventDefault()} onDrop={dropSplit(p.id, "right")} />
                <div class="pd-up" title="上に分けて開く" onDragOver={(e) => e.preventDefault()} onDrop={dropSplit(p.id, "up")} />
                <div class="pd-down" title="下に分けて開く" onDragOver={(e) => e.preventDefault()} onDrop={dropSplit(p.id, "down")} />
              </div>
            )}
          </PaneBody>
        </PaneContext.Provider>
      </div>
    );
  };

  return (
    <div class="panes">
      {l.cols.map((c, ci) => [
        ci > 0 && <div key={`cr${ci}`} class="pane-resize-x" title="ドラッグで幅を変える（ダブルクリックで半分ずつ）" onMouseDown={(e) => e.preventDefault()} onPointerDown={(e) => startResize(e, (f) => (x) => resizeCols(x, ci, f), "x")} onDblClick={() => update((x) => resizeCols(x, ci, 0.5))} />,
        <div key={`c${ci}`} class="pane-col" style={{ flex: `${c.w} 1 0` }}>
          {c.panes.map((p, pi) => [
            pi > 0 && <div key={`rr${p.id}`} class="pane-resize-y" title="ドラッグで高さを変える（ダブルクリックで半分ずつ）" onMouseDown={(e) => e.preventDefault()} onPointerDown={(e) => startResize(e, (f) => (x) => resizeRows(x, ci, pi, f), "y")} onDblClick={() => update((x) => resizeRows(x, ci, pi, 0.5))} />,
            paneView(p),
          ])}
        </div>,
      ])}
      {menu && <TabMenu menu={menu} layout={l} onClose={() => setMenu(null)} update={update} />}
    </div>
  );
}

/** ペインを選び、そのタブを選ぶ */
function select(l: Layout, paneId: string, key: string): Layout {
  const f = focusPane(l, paneId);
  const p = paneOf(f, paneId);
  if (!p || p.active === key) return f;
  return { ...f, cols: f.cols.map((c) => ({ ...c, panes: c.panes.map((q) => (q.id === paneId ? { ...q, active: key } : q)) })) };
}

function TabMenu({ menu, layout, onClose, update }: { menu: Menu; layout: Layout; onClose: () => void; update: (fn: (l: Layout) => Layout, push?: boolean) => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onDown = (e: MouseEvent) => !(e.target as HTMLElement).closest(".tab-menu") && onClose();
    addEventListener("keydown", onKey);
    addEventListener("mousedown", onDown);
    return () => (removeEventListener("keydown", onKey), removeEventListener("mousedown", onDown));
  }, []);
  const p = paneOf(layout, menu.pane);
  if (!p) return null;
  const i = p.tabs.indexOf(menu.key);
  const full = allPanes(layout).length >= MAX_PANES;
  const item = (text: string, fn: (l: Layout) => Layout, disabled = false) => (
    <button disabled={disabled} onClick={() => (update(fn, true), onClose())}>
      {text}
    </button>
  );
  // 「ほか」「右」を閉じるときは、トップ・設計を残す。「全部閉じる」は全部閉じる（利用者が決めた）
  const others = closable(p.tabs.filter((k) => k !== menu.key));
  const right = closable(p.tabs.slice(i + 1));
  const all = p.tabs;
  const multi = allPanes(layout).length > 1;
  return (
    <div class="tab-menu" style={{ left: `${menu.x}px`, top: `${menu.y}px` }}>
      {item("このタブを閉じる", (l) => closeTabs(l, menu.pane, [menu.key]))}
      {item(`ほかのタブを閉じる（${others.length}）`, (l) => closeTabs(l, menu.pane, others), !others.length)}
      {item(`右のタブを閉じる（${right.length}）`, (l) => closeTabs(l, menu.pane, right), !right.length)}
      {multi ? item(`全部閉じる（${p.tabs.length}）。ペインも閉じる`, (l) => closePane(l, menu.pane)) : item(`全部閉じる（${all.length}）`, (l) => closeTabs(l, menu.pane, all), !all.length)}
      {p.preview === menu.key && item("このタブを残す（仮のタブにしない）", (l) => pinTab(l, menu.pane, menu.key))}
      <hr />
      {item("右に分割して開く", (l) => split(l, menu.pane, "right", menu.key), full)}
      {item("下に分割して開く", (l) => split(l, menu.pane, "down", menu.key), full)}
      {multi && item("分割をやめて 1 つに戻す", (l) => unsplit({ ...l, focus: menu.pane }))}
    </div>
  );
}

/** 変換のタブのアイコン（変換したあとのファイル名で選ぶ） */
function ConvIcon({ k }: { k: string }) {
  const c = parseConvertKey(k.slice(4));
  return c ? <FileIcon path={convertedName(c.path, c.kind)} /> : null;
}

/** ペインの本体（スクロールする箱）。タブごとに、読んでいた所を覚えて戻す（scroll-memory.ts） */
function PaneBody({ tab, toLine, children }: { tab: string | null; toLine: boolean; children: preact.ComponentChildren }) {
  const ref = useRef<HTMLElement>(null);
  useScrollMemory(() => ref.current, tab, toLine);
  return (
    <section class={`main pane-body ${isTerm(tab) ? "has-term" : ""}`} ref={ref}>
      {children}
    </section>
  );
}
