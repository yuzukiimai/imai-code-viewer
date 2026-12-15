// 画面の下の欄のターミナル（本物のシェル。サーバーの terminal/terminal-service.ts）。
// - ⌘J（Ctrl+J）・⌃`・上の帯の「ターミナル」で出す・隠す。初めて出すと 1 つ開く。タブの名前はシェルの名前（zsh など）
// - タブ（グループ）ごとに、横に分けて並べられる（◫ で今のタブに足す。▢ で分けるのをやめ、1 つずつのタブに戻す）。＋ で新しいタブ
// - 名前は出さない（利用者が決めた）。タブは 2 つ以上のときだけ、番号で出す
// - 帯の × は、選んでいるターミナル（分けているときは、押して選んだ欄）を閉じる。タブの × はタブの中の全部（シェルも終わる）
// - 隠しても、画面を読み込み直しても、シェルは動いたまま。出すとつなぎ直し、それまでの出力も出す
// - 上の縁をドラッグで高さを変える（ダブルクリックで元の高さ）
// - 描くのは xterm.js。字は Hack Nerd Font（無ければふだんの等幅）。大きさは欄に合わせ、変わったらサーバーにも伝える
import "@xterm/xterm/css/xterm.css";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { useEffect, useRef, useState } from "preact/hooks";
import type { TerminalInfo } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { useStored } from "../../lib/stored.ts";
import { useWorkspace } from "../workspace/context.ts";

const H_DEFAULT = 260;
const H_MIN = 100;
/** ターミナルの字。Nerd Font の記号も 1 文字分の幅に収まる Mono を先に */
const TERM_FONT = '"Hack Nerd Font Mono", "Hack Nerd Font", ui-monospace, "SF Mono", Menlo, Consolas, monospace';

const readGroups = (raw: string | null): string[][] => {
  try {
    const v = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? v.filter(Array.isArray).map((g: unknown[]) => g.filter((x): x is string => typeof x === "string")) : [];
  } catch {
    return [];
  }
};

export function TerminalDock({ onHide }: { onHide: () => void }) {
  const ws = useWorkspace();
  const [list, setList] = useState<TerminalInfo[] | null>(null);
  const [active, setActive] = useStored<string>(`icv.termActive.${ws.id}`, (v) => v ?? "", String);
  /** タブ（グループ）ごとの、横に並べるターミナルの id */
  const [saved, setGroups] = useStored<string[][]>(`icv.termGroups.${ws.id}`, readGroups, (v) => JSON.stringify(v));
  const [height, setHeight] = useStored<number>("icv.termHeight", (v) => Math.max(H_MIN, Number(v) || H_DEFAULT), String);
  const [err, setErr] = useState("");

  // 覚えたグループを、サーバーにあるターミナルに合わせる（無くなったものを外し、知らないものは 1 つずつのタブに）
  const byId = new Map((list ?? []).map((t) => [t.id, t]));
  const groups = list ? saved.map((g) => g.filter((id) => byId.has(id))).filter((g) => g.length) : saved;
  if (list) for (const t of list) if (!groups.some((g) => g.includes(t.id))) groups.push([t.id]);
  const activeGroup = groups.findIndex((g) => g.includes(active));

  const openNew = async (split: boolean) => {
    setErr("");
    try {
      const t = await api.openTerminal(ws.id, 80, 24);
      setList((l) => [...(l ?? []), t]);
      const gi = split ? activeGroup : -1;
      setGroups(gi >= 0 ? groups.map((g, i) => (i === gi ? [...g, t.id] : g)) : [...groups, [t.id]]);
      setActive(t.id);
    } catch (e) {
      setErr(`開けませんでした: ${(e as Error).message}`);
    }
  };
  // 出したとき: 開いているものを読み、無ければ 1 つ開く
  useEffect(() => {
    api.terminals(ws.id).then(
      (l) => {
        setList(l);
        if (!l.length) openNew(false);
        else if (!l.some((t) => t.id === active)) setActive(l[0]!.id);
      },
      (e) => setErr((e as Error).message),
    );
  }, [ws.id]);

  const close = async (ids: string[]) => {
    await Promise.all(ids.map((id) => api.closeTerminal(id).catch(() => {})));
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

  /** 分けるのをやめる: 今のタブの中のターミナルを、1 つずつのタブにする（シェルはそのまま） */
  const unsplit = () => {
    if (activeGroup < 0) return;
    setGroups(groups.flatMap((g, i) => (i === activeGroup ? g.map((id) => [id]) : [g])));
  };
  const curGroup = activeGroup >= 0 ? groups[activeGroup]! : [];

  return (
    <section class="term-dock" style={{ height: `${height}px` }}>
      <div class="term-resize" onPointerDown={startResize} onDblClick={() => setHeight(H_DEFAULT)} title="ドラッグで高さを変える（ダブルクリックで元の高さ）" />
      <div class="term-bar">
        <div class="term-tabs" role="tablist">
          {groups.length > 1 && groups.map((g, i) => (
            <div key={g[0]} role="tab" aria-selected={i === activeGroup} class="term-tab" title={byId.get(g[0]!)?.cwd} onClick={() => setActive(g.at(-1)!)}>
              <span>{i + 1}</span>
              <button class="ptab-x" aria-label="閉じる" title={g.length > 1 ? "このタブのターミナルを全部閉じる（シェルも終わる）" : "閉じる（シェルも終わる）"} onClick={(e) => (e.stopPropagation(), close(g))}>
                ×
              </button>
            </div>
          ))}
        </div>
        <button class="icon-btn" title="新しいタブでターミナルを開く" aria-label="ターミナルを開く" onClick={() => openNew(false)}>
          ＋
        </button>
        <button class="icon-btn" title="今のタブを横に分けて、ターミナルをもう 1 つ開く" aria-label="横に分ける" disabled={activeGroup < 0} onClick={() => openNew(true)}>
          ◫
        </button>
        {curGroup.length > 1 && (
          <button class="icon-btn" title="分けるのをやめる（並べていたターミナルを、1 つずつのタブにする。シェルはそのまま）" aria-label="分けるのをやめる" onClick={unsplit}>
            ▢
          </button>
        )}
        <span class="spacer" />
        {err && <small class="error">{err}</small>}
        <button class="icon-btn" title={curGroup.length > 1 ? "選んでいる欄のターミナルを閉じる（シェルも終わる）" : "このターミナルを閉じる（シェルも終わる）"} aria-label="ターミナルを閉じる" disabled={!byId.has(active)} onClick={() => close([active])}>
          ×
        </button>
        <button class="icon-btn" title="隠す（シェルは動いたまま。⌘J）" aria-label="ターミナルを隠す" onClick={onHide}>
          ▾
        </button>
      </div>
      <div class="term-body">
        {groups.map((g, i) => (
          <div key={g[0]} class="term-group" hidden={i !== activeGroup}>
            {g.map((id) => {
              const t = byId.get(id);
              return t ? <TermView key={id} t={t} shown={i === activeGroup} focused={id === active} split={g.length > 1} onFocus={() => setActive(id)} /> : null;
            })}
          </div>
        ))}
      </div>
    </section>
  );
}

type ViewProps = { t: TerminalInfo; shown: boolean; focused: boolean; split: boolean; onFocus: () => void };

/** 1 つのターミナル。切り替えても消さずに隠す（出力と状態を残す） */
function TermView({ t, shown, focused, split, onFocus }: ViewProps) {
  const box = useRef<HTMLDivElement>(null);
  const termRef = useRef<{ term: Terminal; fit: FitAddon } | null>(null);
  const [ended, setEnded] = useState<number | undefined>(t.exited);

  useEffect(() => {
    const css = getComputedStyle(document.documentElement);
    const v = (n: string, d: string) => css.getPropertyValue(n).trim() || d;
    const term = new Terminal({
      fontFamily: TERM_FONT,
      fontSize: 13,
      cursorBlink: true,
      scrollback: 5000,
      theme: {
        background: v("--bar", "#191a21"),
        foreground: v("--ink", "#f8f8f2"),
        cursor: v("--ink", "#f8f8f2"),
        selectionBackground: "#44475a",
        black: "#21222c",
        red: v("--red", "#ff5555"),
        green: v("--green", "#50fa7b"),
        yellow: v("--yellow", "#f1fa8c"),
        blue: v("--purple", "#bd93f9"),
        magenta: v("--pink", "#ff79c6"),
        cyan: v("--cyan", "#8be9fd"),
        white: v("--ink", "#f8f8f2"),
        brightBlack: v("--sub", "#6272a4"),
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(box.current!);
    termRef.current = { term, fit };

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
      pending += d;
      if (!sending) flush();
    });

    // 出力: SSE。つなぐたびに、サーバーが覚えている出力を全部送ってくるので、先に画面を消す
    const es = new EventSource(api.terminalStreamUrl(t.id));
    es.onopen = () => term.reset();
    es.onmessage = (e) => {
      const m = JSON.parse(e.data) as { d?: string; exit?: number };
      if (m.d) term.write(m.d);
      if (m.exit !== undefined) {
        setEnded(m.exit);
        es.close();
      }
    };

    // 大きさ: 欄に合わせ、変わったらサーバーにも伝える
    let last = "";
    const doFit = () => {
      if (!box.current || box.current.offsetParent === null) return;
      try {
        fit.fit();
      } catch {
        return;
      }
      const k = `${term.cols}x${term.rows}`;
      if (k === last) return;
      last = k;
      api.terminalResize(t.id, term.cols, term.rows).catch(() => {});
    };
    const ro = new ResizeObserver(() => requestAnimationFrame(doFit));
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
      ro.disconnect();
      onData.dispose();
      es.close();
      term.dispose();
      termRef.current = null;
    };
  }, [t.id]);

  // 出したら大きさを合わせる。選んでいるものに入力できるようにする
  useEffect(() => {
    if (!shown) return;
    requestAnimationFrame(() => {
      const r = termRef.current;
      if (!r) return;
      try {
        r.fit.fit();
      } catch {
        // 隠れているときは合わせられない
      }
      if (focused) r.term.focus();
    });
  }, [shown, focused]);

  return (
    <div class={`term-view ${split && focused ? "focused" : ""}`} onPointerDown={onFocus}>
      <div class="term-xterm" ref={box} />
      {ended !== undefined && <p class="term-ended sub">シェルが終わりました（終了コード {ended}）。帯の × で閉じるか、＋ で新しく開いてください。</p>}
    </div>
  );
}
