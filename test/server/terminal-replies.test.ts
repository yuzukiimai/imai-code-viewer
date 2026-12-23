// 端末の余分な返事を捨てる（server/terminal/replies.ts）のテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { createReplyFilter } from "../../src/server/terminal/replies.ts";

const DA = "\x1b[?1;2c";
const BG = "\x1b]11;rgb:1919/1a1a/2121\x1b\\";
const ALL = `${DA}\x1b[?69;0$y\x1b[?2026;2$y\x1b[?2027;0$y\x1b[?2031;0$y\x1b[?2048;0$y\x1bP1$r0m\x1b\\${DA}${BG}\x1b[0n${BG}${DA}`;

test("聞いていない返事は捨て、打った文字は残す", () => {
  const f = createReplyFilter();
  assert.equal(f.input(ALL), "");
  assert.equal(f.input(`ls${ALL}\r`), "ls\r");
  // 矢印・⌥←・F3・Shift+F3・貼り付け・マウスはそのまま
  for (const k of ["\x1b[A", "\x1bb", "\x1bOR", "\x1b[1;2R", "\x1b[200~貼る\x1b[201~", "\x1b[<0;10;5M", "\x1b"]) assert.equal(f.input(k), k);
});

test("聞かれた分は 1 回だけ通す（2 つ目の画面の返事は捨てる）。種類ごとに数える", () => {
  const f = createReplyFilter();
  f.output("\x1b[c\x1b]11;?\x07\x1b[6n\x1b[?2026$p\x1bP$qm\x1b\\");
  const reply = `${DA}${BG}\x1b[12;5R\x1b[?2026;2$y\x1bP1$r0m\x1b\\`;
  assert.equal(f.input(reply), reply);
  assert.equal(f.input(reply), "");
});

test("記号が 2 回の出力に分かれても数える。二重には数えない。遅い返事は捨てる", () => {
  let t = 0;
  const f = createReplyFilter(() => t);
  f.output("abc\x1b]1");
  f.output("1;?\x07");
  f.output("def");
  assert.equal(f.input(BG + BG), BG);
  f.output("\x1b[c");
  t = 3000;
  assert.equal(f.input(DA), "");
});
