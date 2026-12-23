// ターミナル。画面の下の欄か、ペインのタブに出す（帯の「ペインへ」「下へ」で移す。置く場所は Workspace.tsx）（本物のシェル。サーバーの terminal/terminal-service.ts）。
// - ⌘J（Ctrl+J）・⌃`・上の帯の「ターミナル」で出す・隠す。初めて出すと 1 つ開く。タブの名前はシェルの名前（zsh など）
// - タブ（グループ）ごとに、横（◫）か下（⊟）に分けて並べられる。ペインの中では、ペインの ◫・⊟ で分ける。＋ で新しいタブ
// - タブの名前はシェルの名前だけ（zsh。いくつ開いても番号は付けない。利用者が決めた）。分けた欄には名前を出さない
// - 欄（ペイン）ごとの右上の × で、その欄を閉じる（シェルも終わる）。タブの × はタブの中の全部
// - 隠しても、画面を読み込み直しても、シェルは動いたまま。出すとつなぎ直し、それまでの出力も出す
// - 下の欄では、上の縁をドラッグで高さを変える（ダブルクリックで元の高さ）
// - 出力は、プロジェクトごとに 1 本の SSE で全部のターミナルの分が id 付きで届く（ブラウザのつなぎの数を使い切らないため）。
//   ここで受けて、それぞれのターミナルへ渡す
// - 描くのは xterm.js。字は Hack Nerd Font（無ければふだんの等幅）。大きさは欄に合わせ、変わったらサーバーにも伝える
import "@xterm/xterm/css/xterm.css";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { useEffect, useRef, useState } from "preact/hooks";
import type { TerminalInfo } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { openWhileVisible } from "../../lib/visible-sse.ts";
import { MOD } from "../../lib/platform.ts";
import { setStored, useStored } from "../../lib/stored.ts";
import { outputPlayer, type Part, termKey } from "./term-keys.ts";
import { useWorkspace } from "../workspace/context.ts";
import { TERM_FOCUS_EVENT, TERM_NAME_KEY, TERM_SPLIT_EVENT } from "../workspace/panes.ts";
import type { TermPlace } from "../workspace/Workspace.tsx";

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

/** 前の大きさ（桁 x 行）。初めから近い大きさで開く（開いてすぐ大きさが変わると、シェルの初めの表示が乱れる） */
const SIZE_KEY = "icv.termSize";
const lastSize = (): [number, number] => {
  const [c, r] = (localStorage.getItem(SIZE_KEY) ?? "").split("x").map(Number);
  return c && r ? [c, r] : [80, 24];
};

/** 出力の知らせ（サーバーの terminal-service.ts の OutMsg） */
type OutMsg = { id: string; d?: string; exit?: number; reset?: boolean; parts?: Part[]; closed?: boolean };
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

export function TerminalDock({ place, onHide, onMove }: { place: TermPlace | null; onHide: () => void; onMove: (to: TermPlace) => void }) {
  const inPane = place !== "bottom";
  const ws = useWorkspace();
  const [list, setList] = useState<TerminalInfo[] | null>(null);
  const [active, setActive] = useStored<string>(`icv.termActive.${ws.id}`, (v) => v ?? "", String);
  /** タブ（グループ）ごとの、横に並べるターミナルの id */
  const [saved, setGroups] = useStored<string[][]>(`icv.termGroups.${ws.id}`, readGroups, (v) => JSON.stringify(v));
  /** 下に並べるグループ（中のどれかの id が入っていれば、下に並べる） */
  const [down, setDown] = useStored<string[]>(`icv.termDown.${ws.id}`, (raw) => readGroups(`[${raw ?? "[]"}]`)[0] ?? [], (v) => JSON.stringify(v));
  const [height, setHeight] = useStored<number>("icv.termHeight", (v) => Math.max(H_MIN, Number(v) || H_DEFAULT), String);
  const [err, setErr] = useState("");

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
        return;
      }
      const sink = sinks.current.get(m.id);
      if (sink) return sink(m);
      const q = queued.current.get(m.id) ?? [];
      if (m.reset) q.length = 0;
      q.push(m);
      queued.current.set(m.id, q);
      // 知らないターミナル（ほかの画面で開いたもの）なら、一覧を読み直す
      if (!reloading) {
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

  const openNew = async (split: "right" | "down" | null) => {
    setErr("");
    try {
      const t = await api.openTerminal(ws.id, ...lastSize());
      setList((l) => [...(l ?? []), t]);
      const gi = split ? activeGroup : -1;
      setGroups(gi >= 0 ? groups.map((g, i) => (i === gi ? [...g, t.id] : g)) : [...groups, [t.id]]);
      // 1 つのグループは、横か下のどちらかに並べる（最後に選んだ向き）
      if (gi >= 0) setDown([...down.filter((id) => byId.has(id) && !groups[gi]!.includes(id)), ...(split === "down" ? [...groups[gi]!, t.id] : [])]);
      setActive(t.id);
    } catch (e) {
      setErr(`開けませんでした: ${(e as Error).message}`);
    }
  };
  // ペインの ◫・⊟ から
  const splitRef = useRef(openNew);
  splitRef.current = openNew;
  useEffect(() => {
    const on = (e: Event) => void splitRef.current((e as CustomEvent<"right" | "down">).detail);
    addEventListener(TERM_SPLIT_EVENT, on);
    return () => removeEventListener(TERM_SPLIT_EVENT, on);
  }, []);
  // 出したとき: 開いているものを読み、無ければ 1 つ開く
  useEffect(() => {
    api.terminals(ws.id).then(
      (l) => {
        setList(l);
        if (!l.length) openNew(null);
        else if (!l.some((t) => t.id === active)) setActive(l[0]!.id);
      },
      (e) => setErr((e as Error).message),
    );
  }, [ws.id]);

  // 閉じる: 先に画面から外す（サーバーの返事を待たない）
  const close = (ids: string[]) => {
    for (const id of ids) api.closeTerminal(id).catch(() => {});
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
    e.preventDefault();
    const y0 = e.clientY;
    const h0 = height;
    const move = (ev: PointerEvent) => setHeight(Math.max(H_MIN, Math.min(innerHeight - 160, h0 + (y0 - ev.clientY))));
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      document.body.classList.remove("resizing-y");
    };
    document.body.classList.add("resizing-y");
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  };


  return (
    <section class={`term-dock ${inPane ? "in-pane" : ""}`} style={{ height: inPane ? "100%" : `${height}px` }}>
      {!inPane && <div class="term-resize" onMouseDown={(e) => e.preventDefault()} onPointerDown={startResize} onDblClick={() => setHeight(H_DEFAULT)} title="ドラッグで高さを変える（ダブルクリックで元の高さ）" />}
      <div class="term-bar">
        <div class="term-tabs" role="tablist">
          {/* ペインに 1 つだけのときは、ペインのタブと同じ名前が並ぶので出さない */}
          {(!inPane || groups.length > 1) && groups.map((g, i) => (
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
        {!inPane && (
          <>
            <button class="icon-btn" title="今のタブを右に分けて、ターミナルをもう 1 つ開く" aria-label="ターミナルを右に分ける" disabled={activeGroup < 0} onClick={() => openNew("right")}>
              ◫
            </button>
            <button class="icon-btn" title="今のタブを下に分けて、ターミナルをもう 1 つ開く" aria-label="ターミナルを下に分ける" disabled={activeGroup < 0} onClick={() => openNew("down")}>
              ⊟
            </button>
          </>
        )}
        <span class="spacer" />
        {err && <small class="error">{err}</small>}
        <button class="term-move" title={inPane ? "ターミナルを、画面の下の欄に移す" : "ターミナルを、右の本体のペインに移す（タブのドラッグで、置く場所を変えられる）"} onClick={() => onMove(inPane ? "bottom" : "pane")}>
          {inPane ? "下へ" : "ペインへ"}
        </button>
        {!inPane && (
          <button class="icon-btn" title={`隠す（シェルは動いたまま。${MOD}J）`} aria-label="ターミナルを隠す" onClick={onHide}>
            ▾
          </button>
        )}
      </div>
      <div class="term-body">
        {/* 全部を 1 つの入れ物に並べ、場所（左端と幅）だけ変える。タブや欄の出入りで作り直さない（出力・状態を残す） */}
        {(list ?? []).map((t) => {
          const gi = groups.findIndex((g) => g.includes(t.id));
          const g = groups[gi] ?? [t.id];
          const k = g.indexOf(t.id);
          const at = `${(k * 100) / g.length}%`;
          const size = `${100 / g.length}%`;
          const isDown = g.some((id) => down.includes(id));
          return (
            <TermView
              key={t.id}
              t={t}
              shown={gi === activeGroup}
              at={place}
              focused={t.id === active}
              split={g.length > 1}
              after={k > 0 ? (isDown ? "after-y" : "after") : ""}
              place={isDown ? { left: "0", width: "100%", top: at, height: size } : { left: at, width: size, top: "0", height: "100%" }}
              subscribe={subscribe}
              onFocus={() => setActive(t.id)}
              onClose={() => close([t.id])}
            />
          );
        })}
      </div>
    </section>
  );
}

type ViewProps = { t: TerminalInfo; shown: boolean; /** 出している場所。移したら大きさを合わせ直す */ at: TermPlace | null; focused: boolean; split: boolean; after: "" | "after" | "after-y"; place: { left: string; width: string; top: string; height: string }; subscribe: Subscribe; onFocus: () => void; onClose: () => void };

/** 1 つのターミナル。切り替えても消さずに隠す（出力と状態を残す） */
function TermView({ t, shown, at, focused, split, after, place, subscribe, onFocus, onClose }: ViewProps) {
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
    termRef.current = { term, fit: () => doFit() };

    // キーの入力: 順番が入れ替わらないよう、送り終わるまで次をためておく
    let pending = "";
    let sending = false;
    const flush = async () => {
      sending = true;
      while (pending) {
        const d = pending;
        pending = "";
        await api.terminalInput(t.id, d).catch(() => {});
      }
      sending = false;
    };
    const onData = term.onData((d) => {
      if (player.replaying) return;
      pending += d;
      if (!sending) flush();
    });

    const player = outputPlayer(term, () => doFit());
    // 出力: 1 本の SSE から、このターミナルの分を受ける。つなぎ直すと全部送り直してくる（reset）ので、先に画面を消す
    const unsub = subscribe(t.id, (m) => {
      if (m.reset) player.replay(m.parts ?? [{ cols: term.cols, rows: term.rows, d: m.d ?? "" }]);
      else if (m.d) player.write(m.d);
      if (m.exit !== undefined) setEnded(m.exit);
    });

    // 大きさ: 欄に合わせ、変わったらサーバーにも伝える
    let last = "";
    const doFit = () => {
      // 流し直しの間は大きさを変えない（終わったら合わせる）
      if (player.replaying || !box.current || box.current.offsetParent === null) return;
      try {
        fit.fit();
      } catch {
        return;
      }
      const k = `${term.cols}x${term.rows}`;
      if (k === last) return;
      last = k;
      localStorage.setItem(SIZE_KEY, k);
      api.terminalResize(t.id, term.cols, term.rows).catch(() => {});
    };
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
      onData.dispose();
      unsub();
      term.dispose();
      termRef.current = null;
    };
  }, [t.id]);

  // 出したら大きさを合わせる。選んでいるものに入力できるようにする
  useEffect(() => {
    if (!shown || !at) return;
    requestAnimationFrame(() => {
      const r = termRef.current;
      if (!r) return;
      r.fit();
      if (focused) r.term.focus();
    });
  }, [shown, focused, at]);
  // タブのドラッグで移したあと（置き直してドラッグが終わるのを待ってから）
  useEffect(() => {
    if (!shown || !focused) return;
    const on = () => setTimeout(() => termRef.current?.term.focus(), 50);
    addEventListener(TERM_FOCUS_EVENT, on);
    return () => removeEventListener(TERM_FOCUS_EVENT, on);
  }, [shown, focused]);

  return (
    <div class={`term-view ${split && focused ? "focused" : ""} ${after}`} hidden={!shown} style={place} onPointerDown={onFocus}>
      <button class="term-close" aria-label="閉じる" title="このターミナルを閉じる（シェルも終わる）" onPointerDown={(e) => e.stopPropagation()} onClick={onClose}>
        ×
      </button>
      <div class="term-xterm" ref={box} />
      {ended !== undefined && <p class="term-ended sub">シェルが終わりました（終了コード {ended}）。右上の × で閉じるか、＋ で新しく開いてください。</p>}
    </div>
  );
}
