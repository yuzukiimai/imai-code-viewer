// ターミナルの「今の画面」をサーバーでも持つ（画面と同じ xterm.js を、描かずに使う）。
// つなぎ直した画面には、これを書き出したものを送る。出力の文字列を覚えて流し直すと、長く動かして古い分を捨てたとき、
// 一度しか描かない所（claude の入力欄の枠など）や、全画面・マウスなどの設定が欠けて、表示が崩れるため
import { createRequire } from "node:module";
import type { SerializeAddon as Serialize } from "@xterm/addon-serialize";
import type { Terminal as Xterm } from "@xterm/xterm";

const require = createRequire(import.meta.url);
/** さかのぼれる行数。画面（web の TerminalDock.tsx）と同じ */
const SCROLLBACK = 5000;
/** 書き出しの部品が書かない設定: カーソルの点滅・カーソルを隠す・マウスの座標の書き方 */
const EXTRA_MODES = new Set([12, 25, 1005, 1006, 1015, 1016]);

export type Snapshot = { cols: number; rows: number; d: string };

export function createScreen(cols: number, rows: number) {
  const { Terminal } = require("@xterm/xterm") as { Terminal: typeof Xterm };
  const { SerializeAddon } = require("@xterm/addon-serialize") as { SerializeAddon: typeof Serialize };
  // 端末の種類などの問い合わせには、画面のほうが答える（ここの返事は、どこにもつながない）
  const term = new Terminal({ cols, rows, scrollback: SCROLLBACK, allowProposedApi: true });
  const out = new SerializeAddon();
  term.loadAddon(out);
  const modes = new Map<number, boolean>();
  const watch = (on: boolean) => (params: (number | number[])[]) => {
    for (const p of params) if (typeof p === "number" && EXTRA_MODES.has(p)) modes.set(p, on);
    return false; // xterm にも、いつも通り処理させる
  };
  term.parser.registerCsiHandler({ prefix: "?", final: "h" }, watch(true));
  term.parser.registerCsiHandler({ prefix: "?", final: "l" }, watch(false));
  // 端末を初めの状態に戻す記号（reset コマンドなど）
  term.parser.registerEscHandler({ final: "c" }, () => (modes.clear(), false));
  term.parser.registerCsiHandler({ intermediates: "!", final: "p" }, () => (modes.delete(25), false));

  return {
    write: (d: string) => term.write(d),
    /** 前に受けた出力を、前の大きさで描き終えてから変える */
    resize: (c: number, r: number) => term.write("", () => term.resize(c, r)),
    /** ここまでに受けた出力を描き終えたら、今の画面を渡す */
    snapshot: (done: (s: Snapshot) => void) =>
      term.write("", () => {
        const extra = [...modes].map(([m, on]) => `\x1b[?${m}${on ? "h" : "l"}`).join("");
        done({ cols: term.cols, rows: term.rows, d: out.serialize({ scrollback: SCROLLBACK }) + extra });
      }),
    dispose: () => term.dispose(),
  };
}
