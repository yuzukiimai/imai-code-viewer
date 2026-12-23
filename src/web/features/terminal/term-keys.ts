// ターミナルに送る文字の調整（画面の部品から切り離した計算。テストしやすいように）。
// xterm は、修飾キー付きの矢印などを「ESC [1;2D」のような記号で送る。zsh はふつうこれを知らず、「;2D」が文字として入ってしまう

type Key = Pick<KeyboardEvent, "type" | "key" | "code" | "shiftKey" | "altKey" | "ctrlKey" | "metaKey" | "isComposing" | "keyCode">;
const ARROWS: Record<string, string> = { ArrowUp: "A", ArrowDown: "B", ArrowRight: "C", ArrowLeft: "D" };

/**
 * 文字列: 代わりにこれを送る。false: 何も送らない。null: xterm に任せる。
 * full: vim など、画面全体を使うプログラムの中か（そこでは修飾キー付きの矢印に意味があるので、任せる）
 */
export function termKey(e: Key, o: { mac: boolean; full: boolean }): string | false | null {
  if (e.isComposing || e.keyCode === 229) return null;
  // アプリのキー（⌘J・⌃`）。ふつうは Workspace.tsx が先に受けて止める
  if ((o.mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.altKey && !e.shiftKey && e.code === "KeyJ") return false;
  if (e.ctrlKey && e.code === "Backquote") return false;
  if (e.type !== "keydown") return null;
  if (e.metaKey) {
    if (o.mac && !e.ctrlKey && !e.altKey) {
      // Mac の入力欄と同じ: 行の先頭・末尾へ、行の先頭まで消す
      if (e.key === "ArrowLeft") return "\x01";
      if (e.key === "ArrowRight") return "\x05";
      if (e.key === "Backspace") return "\x15";
    }
    // F1・Home・Delete など、名前のあるキーは記号になるので送らない（⌘C・⌘V などの文字のキーと、Enter は任せる）
    return e.key.length > 1 && e.key !== "Enter" && e.key !== "Meta" ? false : null;
  }
  const arrow = ARROWS[e.key];
  if (!arrow || o.full || !(e.shiftKey || e.altKey || e.ctrlKey)) return null;
  // ⌥←・⌥→（⌃ でも）は単語ごとに動く。ほかは、ただの矢印にする
  if ((e.altKey || e.ctrlKey) && arrow === "D") return "\x1bb";
  if ((e.altKey || e.ctrlKey) && arrow === "C") return "\x1bf";
  return `\x1b[${arrow}`;
}

/**
 * 前の出力を流し直している間は、xterm の返事をシェルに送らないための印。
 * 出力の中の問い合わせ（端末の種類・色・カーソルの場所など）に xterm がまた答え、その答えがシェルに文字として入ってしまうため
 */
export function replayGuard(term: { reset(): void; write(d: string, done?: () => void): void }) {
  let n = 0;
  return {
    replay(d: string) {
      n++;
      term.reset();
      term.write(d, () => void n--);
    },
    get active() {
      return n > 0;
    },
  };
}
