// ターミナルに変な文字を入れないための調整（web/features/terminal/term-keys.ts）のテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { replayGuard, termKey } from "../../src/web/features/terminal/term-keys.ts";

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

test("ふつうのキー・vim の中・日本語の変換中は、xterm に任せる", () => {
  for (const k of [key("a"), key("ArrowLeft"), key("j", "c", "KeyJ"), key("c", "m", "KeyC"), key("Enter")]) assert.equal(termKey(k, shell), null);
  assert.equal(termKey(key("ArrowLeft", "s"), { mac: true, full: true }), null);
  assert.equal(termKey({ ...key("ArrowLeft", "s"), isComposing: true }, shell), null);
  assert.equal(termKey(key("j", "c", "KeyJ"), { mac: false, full: false }), false);
});

test("流し直した出力の中の問い合わせには答えない。そのあとの問い合わせには答える", async () => {
  const { Terminal } = createRequire(import.meta.url)("@xterm/xterm") as typeof import("@xterm/xterm");
  const term = new Terminal();
  const guard = replayGuard(term);
  const all: string[] = [];
  const sent: string[] = [];
  term.onData((d) => (all.push(d), guard.active || sent.push(d)));
  guard.replay("$ \x1b[c\x1b[6n");
  await new Promise<void>((r) => term.write("", r));
  assert.equal(all.length, 2, "xterm は、流し直しでも答えようとする");
  assert.deepEqual(sent, []);
  await new Promise<void>((r) => term.write("\x1b[c", r));
  assert.equal(sent.length, 1);
  term.dispose();
});
