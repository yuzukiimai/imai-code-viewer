// ターミナルの中身を描く（本物のシェル。サーバーの terminal/terminal-service.ts）。下の欄か、ペインのタブに出す。
// - それぞれのシェルの画面（TermView）は 1 つだけ作り、置く場所（TermSlot.tsx）へ差し込む。ペイン（Panes.tsx）では 1 つのシェルが 1 つのタブ
// - ⌘J（Ctrl+J）・⌃`・上の帯の「ターミナル」で出す・隠す。初めて出すと 1 つ開く。タブの名前はシェルの名前（zsh など。番号は付けない）
// - 下の欄: タブ（グループ）ごとに、横（◫）か下（⊟）に分けて並べられる。＋ で新しいタブ
// - 欄（ペイン）ごとの右上の × で、その欄を閉じる（シェルも終わる）。タブの × はタブの中の全部
// - 隠しても、画面を読み込み直しても、シェルは動いたまま。出すとつなぎ直し、それまでの出力も出す
// - 下の欄では、上の縁をドラッグで高さを変える（ダブルクリックで元の高さ）
// - 出力は、プロジェクトごとに 1 本の SSE で全部のターミナルの分が id 付きで届く（ブラウザのつなぎの数を使い切らないため）。
//   ここで受けて、それぞれのターミナルへ渡す
// - 描くのは xterm.js。字は Hack Nerd Font（無ければふだんの等幅）
// - 大きさはシェルに 1 つだけ。同じターミナルをいくつもの画面（ブラウザのタブ・ウィンドウ）で出しているときは、最後に触った
//   画面の欄に合わせる。欄に合う大きさをサーバーに頼み、決まった大きさの知らせ（size）を受けて、どの画面も同じ大きさで描く
import "@xterm/xterm/css/xterm.css";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { createPortal } from "preact/compat";
import { useEffect, useRef, useState } from "preact/hooks";
import type { TerminalInfo } from "../../../shared/types.ts";
import { api, ApiError } from "../../api/client.ts";
import { startDrag } from "../../lib/drag.ts";
import { openWhileVisible } from "../../lib/visible-sse.ts";
import { MOD } from "../../lib/platform.ts";
import { setStored, useStored } from "../../lib/stored.ts";
import { inputParts, outputPlayer, type Part, termKey } from "./term-keys.ts";
import { useWorkspace } from "../workspace/context.ts";
import { TERM_EVENT, TERM_FOCUS_EVENT, TERM_NAME_KEY, type TermChange } from "../workspace/panes.ts";
import { activeKey, endShells, openShell, SIZE_KEY } from "./shells.ts";
import { dropHost, hostOf, TermSlot } from "./TermSlot.tsx";

const H_DEFAULT = 260;
const H_MIN = 100;
/** ターミナルの字。Nerd Font の記号も 1 文字分の幅に収まる Mono を先に */
const TERM_FONT = '"Hack Nerd Font Mono", "Hack Nerd Font", ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/** 色は Dracula の決まった 16 色（https://draculatheme.com/spec）。背景は、まわり（layout.css の .term-dock の --bg）と同じ */
const DRACULA = {
  background: "#282a36",
  foreground: "#f8f8f2",
  cursor: "#f8f8f2",
  cursorAccent: "#282a36",
  selectionBackground: "#44475a",
  black: "#21222c",
  red: "#ff5555",
  green: "#50fa7b",
  yellow: "#f1fa8c",
  blue: "#bd93f9",
  magenta: "#ff79c6",
  cyan: "#8be9fd",
  white: "#f8f8f2",
  brightBlack: "#6272a4",
  brightRed: "#ff6e6e",
  brightGreen: "#69ff94",
  brightYellow: "#ffffa5",
  brightBlue: "#d6acff",
  brightMagenta: "#ff92df",
  brightCyan: "#a4ffff",
  brightWhite: "#ffffff",
};

/** 出力の知らせ（サーバーの terminal-service.ts の OutMsg） */
type OutMsg = { id: string; d?: string; size?: { cols: number; rows: number }; exit?: number; reset?: boolean; parts?: Part[]; closed?: boolean };
type Sink = (m: OutMsg) => void;
type Subscribe = (id: string, sink: Sink) => () => void;

const readGroups = (raw: string | null): string[][] => {
  try {
    const v = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? v.filter(Array.isArray).map((g: unknown[]) => g.filter((x): x is string => typeof x === "string")) : [];
  } catch {
    return [];
  }
};

type DockProps = { bottom: boolean; tabs: string[]; fronts: string[]; onHide: () => void; onMove: () => void };
const changePanes = (c: TermChange) => window.dispatchEvent(new CustomEvent(TERM_EVENT, { detail: c }));

export function TerminalDock({ bottom, tabs, fronts, onHide, onMove }: DockProps) {
  const ws = useWorkspace();
  const [list, setList] = useState<TerminalInfo[] | null>(null);
  const [active, setActive] = useStored<string>(activeKey(ws.id), (v) => v ?? "", String);
  /** タブ（グループ）ごとの、横に並べるターミナルの id */
  const [saved, setGroups] = useStored<string[][]>(`icv.termGroups.${ws.id}`, readGroups, (v) => JSON.stringify(v));
  /** 下に並べるグループ（中のどれかの id が入っていれば、下に並べる） */
  const [down, setDown] = useStored<string[]>(`icv.termDown.${ws.id}`, (raw) => readGroups(`[${raw ?? "[]"}]`)[0] ?? [], (v) => JSON.stringify(v));
  const [height, setHeight] = useStored<number>("icv.termHeight", (v) => Math.max(H_MIN, Number(v) || H_DEFAULT), String);
  const [err, setErr] = useState("");
  const known = useRef(new Set<string>());
  known.current = new Set((list ?? []).map((t) => t.id));

  // 出力を 1 本の SSE で受け、ターミナルごとに渡す。まだ描く用意ができていないターミナルの分は、ためておく
  const sinks = useRef(new Map<string, Sink>());
  const queued = useRef(new Map<string, OutMsg[]>());
  const subscribe: Subscribe = (id, sink) => {
    sinks.current.set(id, sink);
    for (const m of queued.current.get(id) ?? []) sink(m);
    queued.current.delete(id);
    return () => void sinks.current.delete(id);
  };
  useEffect(() => {
    let reloading = false;
    const onOut = (e: MessageEvent<string>) => {
      const m = JSON.parse(e.data) as OutMsg;
      if (m.closed) {
        // ほかの画面で閉じたものも外す
        setList((l) => l?.filter((t) => t.id !== m.id) ?? l);
        dropHost(m.id);
        changePanes({ type: "fix", drop: [m.id] });
        return;
      }
      const sink = sinks.current.get(m.id);
      if (sink) return sink(m);
      const q = queued.current.get(m.id) ?? [];
      if (m.reset) q.length = 0;
      q.push(m);
      queued.current.set(m.id, q);
      // 知らないターミナル（ほかの画面で開いたもの）なら、一覧を読み直す
      if (!reloading && !known.current.has(m.id)) {
        reloading = true;
        api.terminals(ws.id).then((l) => setList((cur) => (cur && l.every((t) => cur.some((c) => c.id === t.id)) ? cur : l)), () => {}).finally(() => (reloading = false));
      }
    };
    // 画面が見えている間だけつなぐ（lib/visible-sse.ts）。見えたらつなぎ直し、サーバーが覚えている出力を全部送り直してくる（reset）
    return openWhileVisible(api.terminalsStreamUrl(ws.id), onOut);
  }, [ws.id]);

  // 覚えたグループを、サーバーにあるターミナルに合わせる（無くなったものを外し、知らないものは 1 つずつのタブに）
  const byId = new Map((list ?? []).map((t) => [t.id, t]));
  const groups = list ? saved.map((g) => g.filter((id) => byId.has(id))).filter((g) => g.length) : saved;
  if (list) for (const t of list) if (!groups.some((g) => g.includes(t.id))) groups.push([t.id]);
  const activeGroup = groups.findIndex((g) => g.includes(active));

  // ペインのタブの名前にする
  const name = byId.get(active)?.title;
  useEffect(() => {
    if (name) setStored(TERM_NAME_KEY, name);
  }, [name]);

  // 下の欄で、新しく開く
  const openNew = async (split: "right" | "down" | null) => {
    setErr("");
    try {
      const t = await openShell(ws.id);
      setList((l) => [...(l ?? []).filter((x) => x.id !== t.id), t]);
      const gi = split ? activeGroup : -1;
      setGroups(gi >= 0 ? groups.map((g, i) => (i === gi ? [...g, t.id] : g)) : [...groups, [t.id]]);
      // 1 つのグループは、横か下のどちらかに並べる（最後に選んだ向き）
      if (gi >= 0) setDown([...down.filter((id) => byId.has(id) && !groups[gi]!.includes(id)), ...(split === "down" ? [...groups[gi]!, t.id] : [])]);
      setActive(t.id);
    } catch (e) {
      setErr(`開けませんでした: ${(e as Error).message}`);
    }
  };
  // 一覧を読む: 出したとき、ペインに知らないターミナルのタブがあるとき（今開いたもの・サーバーを起動し直す前のもの）
  const unknown = tabs.filter((id) => !known.current.has(id)).join();
  /** 打ったシェルが無かった回数。増えたら読み直す */
  const [gone, setGone] = useState(0);
  const seenGone = useRef(0);
  useEffect(() => {
    if (list && !unknown && seenGone.current === gone) return;
    seenGone.current = gone;
    let alive = true;
    api.terminals(ws.id).then(
      async (l) => {
        if (!alive) return;
        const dead = tabs.filter((id) => !l.some((t) => t.id === id));
        if (dead.length && dead.length === tabs.length) {
          // 全部無い（サーバーを起動し直した）なら、1 つを新しいシェルに替え、ほかは外す
          const t = l[0] ?? (await openShell(ws.id));
          setList(l.length ? l : [t]);
          setActive(t.id);
          return changePanes({ type: "fix", rename: [dead[0]!, t.id], drop: dead.slice(1) });
        }
        setList(l);
        if (dead.length) changePanes({ type: "fix", drop: dead });
        if (!l.length && bottom) openNew(null);
        else if (l.length && !l.some((t) => t.id === active)) setActive((l.find((t) => fronts.includes(t.id)) ?? l[0]!).id);
      },
      (e) => setErr((e as Error).message),
    );
    return () => void (alive = false);
  }, [ws.id, unknown, bottom, gone]);

  // 選んでいたものが無くなったら（ペインで閉じた・ほかの画面で閉じた）、出ているものを選ぶ
  useEffect(() => {
    if (!list?.length || list.some((t) => t.id === active)) return;
    setActive((list.find((t) => fronts.includes(t.id)) ?? list[0]!).id);
  }, [list, active]);

  // タブを押した・移したあと、打てるようにする（ドラッグが終わるのを待ってから）
  const focusers = useRef(new Map<string, () => void>());
  useEffect(() => {
    const on = (e: Event) => setTimeout(() => focusers.current.get((e as CustomEvent<string>).detail)?.(), 50);
    addEventListener(TERM_FOCUS_EVENT, on);
    return () => removeEventListener(TERM_FOCUS_EVENT, on);
  }, []);

  // 閉じる: 先に画面から外す（サーバーの返事を待たない）
  const close = (ids: string[]) => {
    endShells(ids);
    const rest = (list ?? []).filter((t) => !ids.includes(t.id));
    const restGroups = groups.map((g) => g.filter((id) => !ids.includes(id))).filter((g) => g.length);
    setList(rest);
    setGroups(restGroups);
    if (ids.includes(active)) {
      const gi = Math.min(Math.max(activeGroup, 0), restGroups.length - 1);
      setActive(restGroups[gi]?.at(-1) ?? "");
    }
    if (!rest.length) onHide();
  };

  const startResize = (e: PointerEvent) => {
    const y0 = e.clientY;
    const h0 = height;
    startDrag(e, "y", (ev) => setHeight(Math.max(H_MIN, Math.min(innerHeight - 160, h0 + (y0 - ev.clientY)))));
  };


  // 下の欄とペインを行き来しても作り直さないよう、画面はいつも同じ所に並べて書く
  const views = (list ?? []).map((t) => (
    <TermPortal
      key={t.id}
      t={t}
      onGone={() => setGone((n) => n + 1)}
      shown={bottom ? !!groups[activeGroup]?.includes(t.id) : fronts.includes(t.id)}
      at={bottom ? "bottom" : "pane"}
      focused={t.id === active}
      subscribe={subscribe}
      focusers={focusers.current}
      onFocus={() => setActive(t.id)}
      onClose={bottom ? () => close([t.id]) : null}
    />
  ));
  const dock = bottom && (
    <section class="term-dock" style={{ height: `${height}px` }}>
      <div class="term-resize" onMouseDown={(e) => e.preventDefault()} onPointerDown={startResize} onDblClick={() => setHeight(H_DEFAULT)} title="ドラッグで高さを変える（ダブルクリックで元の高さ）" />
      <div class="term-bar">
        <div class="term-tabs" role="tablist">
          {groups.map((g, i) => (
            <div key={g[0]} role="tab" aria-selected={i === activeGroup} class="term-tab" title={byId.get(g[0]!)?.cwd} onClick={() => setActive(g.at(-1)!)}>
              <span>{byId.get(g[0]!)?.title ?? "…"}</span>
              <button class="ptab-x" aria-label="閉じる" title={g.length > 1 ? "このタブのターミナルを全部閉じる（シェルも終わる）" : "閉じる（シェルも終わる）"} onClick={(e) => (e.stopPropagation(), close(g))}>
                ×
              </button>
            </div>
          ))}
        </div>
        <button class="icon-btn" title="新しいタブでターミナルを開く" aria-label="ターミナルを開く" onClick={() => openNew(null)}>
          ＋
        </button>
        <button class="icon-btn" title="今のタブを右に分けて、ターミナルをもう 1 つ開く" aria-label="ターミナルを右に分ける" disabled={activeGroup < 0} onClick={() => openNew("right")}>
          ◫
        </button>
        <button class="icon-btn" title="今のタブを下に分けて、ターミナルをもう 1 つ開く" aria-label="ターミナルを下に分ける" disabled={activeGroup < 0} onClick={() => openNew("down")}>
          ⊟
        </button>
        <span class="spacer" />
        {err && <small class="error">{err}</small>}
        <button class="term-move" title="ターミナルを全部、右の本体のペインに移す（ファイルのタブと同じように、並べ替え・分割ができる）" onClick={onMove}>
          ペインへ
        </button>
        <button class="icon-btn" title={`隠す（シェルは動いたまま。${MOD}J）`} aria-label="ターミナルを隠す" onClick={onHide}>
          ▾
        </button>
      </div>
      <div class="term-body">
        {/* 全部を 1 つの入れ物に並べ、場所と大きさだけ変える */}
        {(list ?? []).map((t) => {
          const gi = groups.findIndex((g) => g.includes(t.id));
          const g = groups[gi] ?? [t.id];
          const k = g.indexOf(t.id);
          const at = `${(k * 100) / g.length}%`;
          const size = `${100 / g.length}%`;
          const isDown = g.some((id) => down.includes(id));
          const line = k > 0 ? (isDown ? "after-y" : "after") : "";
          return (
            <div
              key={t.id}
              class={`term-cell ${line} ${g.length > 1 && t.id === active ? "focused" : ""}`}
              hidden={gi !== activeGroup}
              style={isDown ? { left: "0", width: "100%", top: at, height: size } : { left: at, width: size, top: "0", height: "100%" }}
            >
              <TermSlot id={t.id} />
            </div>
          );
        })}
      </div>
    </section>
  );
  return (
    <>
      {dock}
      {views}
    </>
  );
}

type ViewProps = {
  t: TerminalInfo;
  shown: boolean;
  /** 出している場所。移したら大きさを合わせ直す */
  at: "bottom" | "pane";
  focused: boolean;
  subscribe: Subscribe;
  /** 打てるようにする関数を入れておく所（id ごと） */
  focusers: Map<string, () => void>;
  onFocus: () => void;
  /** 右上の ×。ペインでは、タブの × があるので出さない */
  onClose: (() => void) | null;
  /** 打ったら、シェルがサーバーに無かった */
  onGone: () => void;
};

/** 置く場所（TermSlot）へ差し込む入れ物に描く。初めて見せるまでは作らない（隠れている間は、字の幅を測れないため） */
function TermPortal(p: ViewProps) {
  const seen = useRef(false);
  seen.current ||= p.shown;
  return createPortal(seen.current ? <ShellView {...p} /> : null, hostOf(p.t.id));
}

/** 1 つのターミナル。切り替えても消さずに隠す（出力と状態を残す） */
function ShellView({ t, shown, at, focused, subscribe, focusers, onFocus, onClose, onGone }: ViewProps) {
  const goneRef = useRef(onGone);
  goneRef.current = onGone;
  const box = useRef<HTMLDivElement>(null);
  const termRef = useRef<{ term: Terminal; fit: () => void } | null>(null);
  const [ended, setEnded] = useState<number | undefined>(t.exited);

  useEffect(() => {
    const term = new Terminal({
      fontFamily: TERM_FONT,
      fontSize: 13,
      cursorBlink: true,
      scrollback: 5000,
      theme: DRACULA,
    });
    // アプリのキーや、シェルが知らない記号になるキーを、文字として渡さない（term-keys.ts）
    term.attachCustomKeyEventHandler((e) => {
      const k = termKey(e, { mac: MOD === "⌘", full: term.buffer.active.type === "alternate" });
      if (k === null) return true;
      e.preventDefault();
      if (k) term.input(k);
      return false;
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(box.current!);
    termRef.current = { term, fit: () => claim() };
    focusers.set(t.id, () => term.focus());

    // キーの入力: 順番が入れ替わらないよう、送り終わるまで次をためておく
    let pending = "";
    let sending = false;
    const flush = async () => {
      sending = true;
      while (pending) {
        const d = pending;
        pending = "";
        for (const part of inputParts(d)) {
          const e = await api.terminalInput(t.id, part).then(() => null, (e: unknown) => e);
          // サーバーを起動し直して、シェルが無くなっていた: 一覧を読み直して、新しいシェルに替える
          if (e instanceof ApiError && e.status === 404 && !over) goneRef.current();
          if (e) break;
        }
      }
      sending = false;
    };
    const onData = term.onData((d) => {
      if (player.replaying) return;
      pending += d;
      if (!sending) flush();
    });

    let first = true;
    const player = outputPlayer(term, () => {
      // つなぎ直しただけの、触っていない画面では、大きさを取らない
      if (first || document.hasFocus()) claim();
      first = false;
    });
    // 出力: 1 本の SSE から、このターミナルの分を受ける。つなぎ直すと全部送り直してくる（reset）ので、先に画面を消す
    const unsub = subscribe(t.id, (m) => {
      if (m.reset) player.replay(m.parts ?? [{ cols: term.cols, rows: term.rows, d: m.d ?? "" }]);
      else if (m.size) player.resize(m.size.cols, m.size.rows);
      else if (m.d) player.write(m.d);
      if (m.exit !== undefined) {
        over = true;
        setEnded(m.exit);
      }
    });

    // 大きさ: 欄に合う大きさをサーバーに頼む。描く大きさは、サーバーからの知らせ（size）で変える
    let over = t.exited !== undefined;
    let asked = "";
    const want = () => {
      // 流し直しの間は大きさを変えない（終わったら合わせる）
      if (player.replaying || !box.current || box.current.offsetParent === null) return null;
      const d = fit.proposeDimensions();
      if (!d || !Number.isFinite(d.cols) || !Number.isFinite(d.rows)) return null;
      // サーバーの決まり（terminal-service.ts の clamp）と同じ範囲に
      return { cols: Math.min(500, Math.max(20, d.cols)), rows: Math.min(200, Math.max(5, d.rows)) };
    };
    /** この画面の大きさにする（触った・出したとき） */
    const claim = () => {
      const d = want();
      if (!d) return;
      asked = `${d.cols}x${d.rows}`;
      // シェルが終わっていれば、サーバーは何もしないので、ここで変える
      if (over) return term.resize(d.cols, d.rows);
      if (d.cols === term.cols && d.rows === term.rows) return;
      localStorage.setItem(SIZE_KEY, asked);
      api.terminalResize(t.id, d.cols, d.rows).catch(() => {});
    };
    /** 欄の大きさが変わったときだけ合わせる（ほかの画面に合わせて描き直しただけなら、取り返さない） */
    const doFit = () => {
      const d = want();
      if (d && `${d.cols}x${d.rows}` !== asked) claim();
    };
    addEventListener("focus", claim);
    const el = box.current!;
    el.addEventListener("focusin", claim);
    el.addEventListener("pointerdown", claim);
    // 境目のドラッグの間、動くたびにシェルに伝えると、入力の行を何度も描き直して乱れる。止まってから 1 回だけ合わせる
    let timer = 0;
    const fitSoon = () => {
      clearTimeout(timer);
      timer = window.setTimeout(doFit, 60);
    };
    const ro = new ResizeObserver(fitSoon);
    ro.observe(box.current!);
    requestAnimationFrame(doFit);
    // 字（Hack Nerd Font）を読み終えたら、字の幅を測り直す（読み終える前に測ると、ずれる）
    document.fonts
      ?.load('13px "Hack Nerd Font Mono"')
      .then(() => {
        term.options.fontFamily = TERM_FONT;
        requestAnimationFrame(doFit);
      })
      .catch(() => {});

    return () => {
      clearTimeout(timer);
      player.stop();
      ro.disconnect();
      removeEventListener("focus", claim);
      el.removeEventListener("focusin", claim);
      el.removeEventListener("pointerdown", claim);
      onData.dispose();
      unsub();
      term.dispose();
      termRef.current = null;
      focusers.delete(t.id);
    };
  }, [t.id]);

  // 出したら大きさを合わせる。選んでいるものに入力できるようにする
  useEffect(() => {
    if (!shown) return;
    requestAnimationFrame(() => {
      const r = termRef.current;
      if (!r) return;
      r.fit();
      if (focused) r.term.focus();
    });
  }, [shown, focused, at]);
  return (
    <div class="term-view" onPointerDown={onFocus}>
      {onClose && (
        <button class="term-close" aria-label="閉じる" title="このターミナルを閉じる（シェルも終わる）" onPointerDown={(e) => e.stopPropagation()} onClick={onClose}>
          ×
        </button>
      )}
      <div class="term-xterm" ref={box} />
      {ended !== undefined && <p class="term-ended sub">シェルが終わりました（終了コード {ended}）。× で閉じるか、＋ で新しく開いてください。</p>}
    </div>
  );
}
