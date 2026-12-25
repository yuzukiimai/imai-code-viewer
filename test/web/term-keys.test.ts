// ターミナルに変な文字を入れないための調整（web/features/terminal/term-keys.ts）のテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { inputParts, outputPlayer, termKey } from "../../src/web/features/terminal/term-keys.ts";

const key = (key: string, mods = "", code = key) => ({
  type: "keydown", key, code, keyCode: 0, isComposing: false,
  shiftKey: mods.includes("s"), altKey: mods.includes("a"), ctrlKey: mods.includes("c"), metaKey: mods.includes("m"),
});
const shell = { mac: true, full: false };

test("修飾キー付きの矢印などで、記号を文字として送らない", () => {
  assert.equal(termKey(key("ArrowLeft", "s"), shell), "\x1b[D");
  assert.equal(termKey(key("ArrowLeft", "a"), shell), "\x1bb");
  assert.equal(termKey(key("ArrowRight", "m"), shell), "\x05");
  assert.equal(termKey(key("Backspace", "m"), shell), "\x15");
  assert.equal(termKey(key("Delete", "m"), shell), false);
  assert.equal(termKey(key("j", "m", "KeyJ"), shell), false);
});

test("⌥ と英字は、˙ などの字にしない。⌥H・⌥L はアプリの「戻る・進む」なので送らない", () => {
  assert.equal(termKey(key("˙", "a", "KeyH"), shell), false);
  assert.equal(termKey({ ...key("Process", "a", "KeyL"), keyCode: 229 }, shell), false);
  assert.equal(termKey(key("∂", "a", "KeyD"), shell), "\x1bd");
  assert.equal(termKey(key("\\", "a", "IntlYen"), shell), null);
});

test("Shift+Enter は改行。画面全体を使う中では ⌃J。変換中は任せる", () => {
  assert.equal(termKey(key("Enter", "s"), shell), "\x1b\r");
  assert.equal(termKey(key("Enter", "s"), { mac: true, full: true }), "\n");
  assert.equal(termKey({ ...key("Enter", "s"), keyCode: 229 }, shell), null);
  assert.equal(termKey(key("Home", "s"), shell), "\x1b[H");
  assert.equal(termKey(key("Tab", "s"), shell), null);
  assert.equal(termKey(key("A", "s", "KeyA"), shell), null);
});

test("ふつうのキー・vim の中・日本語の変換中は、xterm に任せる", () => {
  for (const k of [key("a"), key("ArrowLeft"), key("j", "c", "KeyJ"), key("c", "m", "KeyC"), key("Enter")]) assert.equal(termKey(k, shell), null);
  assert.equal(termKey(key("ArrowLeft", "s"), { mac: true, full: true }), null);
  assert.equal(termKey({ ...key("ArrowLeft", "s"), isComposing: true }, shell), null);
  assert.equal(termKey(key("j", "c", "KeyJ"), { mac: false, full: false }), false);
});

const { Terminal } = createRequire(import.meta.url)("@xterm/xterm") as typeof import("@xterm/xterm");

test("流し直した出力の中の問い合わせには答えない。そのあとの問い合わせには答える", async () => {
  const term = new Terminal();
  const player = outputPlayer(term, () => {});
  const all: string[] = [];
  const sent: string[] = [];
  term.onData((d) => (all.push(d), player.replaying || sent.push(d)));
  const done = player.replay([{ cols: 80, rows: 24, d: "$ \x1b[c\x1b[6n" }]);
  player.write("\x1b[c");
  await done;
  assert.equal(all.length, 2, "xterm は、流し直しでも答えようとする");
  assert.deepEqual(sent, []);
  await new Promise<void>((r) => term.write("", r));
  assert.equal(sent.length, 1, "流し直しの間に届いた新しい出力は、後で描いて答える");
  term.dispose();
});

test("流し直すときは、出たときの幅で描く（zsh の消した % が残らない）", async () => {
  // zsh がプロンプトの前に出すもの: % のあとに幅いっぱいの空白、行の先頭に戻って、残りを消す
  const prompt = (cols: number) => `%${" ".repeat(cols - 1)}\r \r\x1b[J$ `;
  const term = new Terminal({ cols: 40, rows: 10 });
  const player = outputPlayer(term, () => term.resize(60, 10));
  const lines = () => Array.from({ length: 10 }, (_, i) => term.buffer.active.getLine(i)?.translateToString(true) ?? "").filter(Boolean);
  await new Promise<void>((r) => term.write(prompt(100), r));
  assert.ok(lines().some((l) => l.includes("%")), "違う幅だと残る");
  await player.replay([{ cols: 100, rows: 10, d: `${prompt(100)}a\r\n` }, { cols: 50, rows: 10, d: prompt(50) }]);
  assert.deepEqual(lines(), ["$ a", "$ "]);
  term.dispose();
});

test("大きさの知らせは、前に届いた出力を描いてから効かせる。流し直しの間に届いたら、その後に順に", async () => {
  const log: string[] = [];
  const term = { reset: () => void log.push("reset"), resize: (c: number) => void log.push(`size ${c}`), write: (d: string, done?: () => void) => (d && log.push(d), void queueMicrotask(() => done?.())) };
  const player = outputPlayer(term, () => void log.push("終わり"));
  const done = player.replay([{ cols: 80, rows: 24, d: "a" }]);
  player.write("b");
  player.resize(50, 24);
  await done;
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(log, ["reset", "size 80", "a", "b", "終わり", "size 50"]);
});

test("長い貼り付けは、文字を途中で切らずに分ける", () => {
  const d = `${"あ".repeat(14_999)}😀${"\x1b".repeat(20_000)}`;
  const parts = inputParts(d);
  assert.equal(parts.join(""), d);
  assert.ok(parts.every((p) => p.length <= 15_000 && JSON.stringify({ data: p }).length < 100_000));
  assert.ok(parts[1]!.startsWith("😀"));
  assert.deepEqual(inputParts(""), []);
});
