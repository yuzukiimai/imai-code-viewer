// 画面の下の欄のターミナル（本物のシェル。サーバーの terminal/terminal-service.ts）。
// - 上の帯の「ターミナル」か ⌃`（Ctrl + バッククォート）で出す・隠す。初めて出すと 1 つ開く
// - 複数開ける（＋）。タブを押すと切り替え、× で閉じる（シェルも終わる）
// - 隠しても、画面を読み込み直しても、シェルは動いたまま。出すとつなぎ直し、それまでの出力も出す
// - 上の縁をドラッグで高さを変える（ダブルクリックで元の高さ）
// - 描くのは xterm.js。大きさは欄に合わせ（FitAddon）、変わったらサーバーにも伝える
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

export function TerminalDock({ onHide }: { onHide: () => void }) {
  const ws = useWorkspace();
  const [list, setList] = useState<TerminalInfo[] | null>(null);
  const [active, setActive] = useStored<string>(`icv.termActive.${ws.id}`, (v) => v ?? "", String);
  const [height, setHeight] = useStored<number>("icv.termHeight", (v) => Math.max(H_MIN, Number(v) || H_DEFAULT), String);
  const [err, setErr] = useState("");

  const reload = () =>
    api.terminals(ws.id).then(
      (l) => (setList(l), l),
      (e) => (setErr((e as Error).message), [] as TerminalInfo[]),
    );
  const openNew = async () => {
    setErr("");
    try {
      const t = await api.openTerminal(ws.id, 80, 24);
      setList((l) => [...(l ?? []), t]);
      setActive(t.id);
    } catch (e) {
      setErr(`開けませんでした: ${(e as Error).message}`);
    }
  };
  // 出したとき: 開いているものを読み、無ければ 1 つ開く
  useEffect(() => {
    reload().then((l) => {
      if (!l.length) openNew();
      else if (!l.some((t) => t.id === active)) setActive(l[0]!.id);
    });
  }, [ws.id]);

  const close = async (id: string) => {
    await api.closeTerminal(id).catch(() => {});
    const rest = (list ?? []).filter((t) => t.id !== id);
    setList(rest);
    if (active === id) setActive(rest.at(-1)?.id ?? "");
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
    <section class="term-dock" style={{ height: `${height}px` }}>
      <div class="term-resize" onPointerDown={startResize} onDblClick={() => setHeight(H_DEFAULT)} title="ドラッグで高さを変える（ダブルクリックで元の高さ）" />
      <div class="term-bar">
        <b class="term-label">ターミナル</b>
        <div class="term-tabs" role="tablist">
          {(list ?? []).map((t) => (
            <div key={t.id} role="tab" aria-selected={t.id === active} class="term-tab" title={t.cwd} onClick={() => setActive(t.id)}>
              <span>{t.title}</span>
              <button class="ptab-x" aria-label="閉じる" title="閉じる（シェルも終わる）" onClick={(e) => (e.stopPropagation(), close(t.id))}>
                ×
              </button>
            </div>
          ))}
        </div>
        <button class="icon-btn" title="ターミナルをもう 1 つ開く" aria-label="ターミナルを開く" onClick={openNew}>
          ＋
        </button>
        <span class="spacer" />
        {err && <small class="error">{err}</small>}
        <button class="icon-btn" title="隠す（シェルは動いたまま。⌃`）" aria-label="ターミナルを隠す" onClick={onHide}>
          ▾
        </button>
      </div>
      <div class="term-body">
        {(list ?? []).map((t) => (
          <TermView key={t.id} t={t} shown={t.id === active} />
        ))}
      </div>
    </section>
  );
}

/** 1 つのターミナル。切り替えても消さずに隠す（出力と状態を残す） */
function TermView({ t, shown }: { t: TerminalInfo; shown: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const termRef = useRef<{ term: Terminal; fit: FitAddon } | null>(null);
  const [ended, setEnded] = useState<number | undefined>(t.exited);

  useEffect(() => {
    const css = getComputedStyle(document.documentElement);
    const v = (n: string, d: string) => css.getPropertyValue(n).trim() || d;
    const term = new Terminal({
      fontFamily: v("--mono", "monospace"),
      fontSize: 13,
      cursorBlink: true,
      scrollback: 5000,
      allowProposedApi: false,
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

    return () => {
      ro.disconnect();
      onData.dispose();
      es.close();
      term.dispose();
      termRef.current = null;
    };
  }, [t.id]);

  // 出したら大きさを合わせて、入力できるようにする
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
      r.term.focus();
    });
  }, [shown]);

  return (
    <div class="term-view" hidden={!shown}>
      <div class="term-xterm" ref={box} />
      {ended !== undefined && <p class="term-ended sub">シェルが終わりました（終了コード {ended}）。× で閉じるか、＋ で新しく開いてください。</p>}
    </div>
  );
}
