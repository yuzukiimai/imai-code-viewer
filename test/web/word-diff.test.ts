// 行の中の、単語の単位の差分のテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { wordDiff } from "../../src/web/lib/word-diff.ts";

const pick = (s: string, rs: { start: number; end: number }[]) => rs.map((r) => s.slice(r.start, r.end));

test("変わった単語だけを返す", () => {
  const a = "export const a = 1;";
  const b = "export const a = 2;";
  const d = wordDiff(a, b)!;
  assert.deepEqual(pick(a, d.del), ["1"]);
  assert.deepEqual(pick(b, d.add), ["2"]);
});

test("続いて変わった所は 1 つにまとめ、足しただけなら消した側は空", () => {
  const a = "foo(a);";
  const b = "foo(a, b, c);";
  const d = wordDiff(a, b)!;
  assert.deepEqual(d.del, []);
  assert.deepEqual(pick(b, d.add), [", b, c"]);
});

test("空白だけの違いは印を付けない", () => {
  const d = wordDiff("if (x) {", "if  (x) {")!;
  assert.deepEqual(d, { del: [], add: [] });
});

test("似ていない行どうしは null（行全体の色で十分）", () => {
  assert.equal(wordDiff("return a;", "const total = items.reduce(sum, 0);"), null);
});

test("同じ行は、何も印を付けない", () => {
  assert.deepEqual(wordDiff("a b", "a b"), { del: [], add: [] });
});
