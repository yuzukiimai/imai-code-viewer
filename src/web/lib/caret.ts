// マウスの下にある、コードの行と桁を調べる。コードの行は <div data-line="n"> の中の <code>。
// 桁は 1 から数える（UTF-16 の文字数。サーバーの言語サーバーと同じ数え方）。

/** col は名前の頭の桁（名前の上でなければ charCol と同じ）。charCol はマウスの下の文字の桁。word は名前（記号の上なら ""） */
export type CodePos = { line: number; col: number; word: string; charCol: number };

const WORD = /[\p{L}\p{N}_$]/u;

function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  const d = document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null };
  if (typeof document.caretPositionFromPoint === "function") {
    const p = document.caretPositionFromPoint(x, y);
    return p ? { node: p.offsetNode, offset: p.offset } : null;
  }
  const r = d.caretRangeFromPoint?.(x, y);
  return r ? { node: r.startContainer, offset: r.startOffset } : null;
}

/** (x, y) にある文字の位置。anyChar が false なら名前の上だけ（それ以外は null）。空白の上は null */
export function codePosAt(x: number, y: number, anyChar = false): CodePos | null {
  const c = caretAt(x, y);
  if (!c || c.node.nodeType !== Node.TEXT_NODE) return null;
  const code = c.node.parentElement?.closest<HTMLElement>("[data-line] > code");
  const lineEl = code?.parentElement;
  if (!code || !lineEl) return null;
  // 文字のすぐ右・左のすき間で取れることがあるので、実際にその文字の上かを確かめる
  let offset = c.offset;
  const text = c.node.textContent ?? "";
  const over = (i: number) => {
    if (i < 0 || i >= text.length) return false;
    const r = document.createRange();
    r.setStart(c.node, i);
    r.setEnd(c.node, i + 1);
    const b = r.getBoundingClientRect();
    return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
  };
  if (!over(offset)) {
    if (over(offset - 1)) offset--;
    else return null;
  }
  const ch = text[offset] ?? "";
  const isWordChar = WORD.test(ch);
  if (!isWordChar && (!anyChar || !ch.trim())) return null;
  const before = document.createRange();
  before.setStart(code, 0);
  before.setEnd(c.node, offset);
  const col = before.toString().length + 1;
  if (!isWordChar) return { line: Number(lineEl.dataset.line), col, word: "", charCol: col };
  const full = code.textContent ?? "";
  let s = col - 1;
  let e = col - 1;
  while (s > 0 && WORD.test(full[s - 1]!)) s--;
  while (e < full.length - 1 && WORD.test(full[e + 1]!)) e++;
  // 名前の頭の位置にそろえる（同じ名前の上で動かしても、聞き直さないように）
  return { line: Number(lineEl.dataset.line), col: s + 1, word: full.slice(s, e + 1), charCol: col };
}
