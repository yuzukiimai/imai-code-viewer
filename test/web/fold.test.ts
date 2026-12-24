// 差分で、変わっていない所をたたむ計算（web/lib/fold.ts）のテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { around, foldSpans, headingAbove } from "../../src/web/lib/fold.ts";

test("変わった行の前後 3 行を残して、ほかをたたむ", () => {
  assert.deepEqual(foldSpans(20, [around(10)]), [{ start: 1, end: 6 }, { start: 14, end: 20 }]);
  assert.deepEqual(foldSpans(20, [around(2), around(19)]), [{ start: 6, end: 15 }]);
});

test("近い変更はつなげ、1 行だけの所はたたまない。はみ出した範囲があってもよい", () => {
  assert.deepEqual(foldSpans(20, [around(1), around(9)]), [{ start: 13, end: 20 }]);
  assert.deepEqual(foldSpans(9, [around(1), around(9)]), []);
  assert.deepEqual(foldSpans(5, [around(100), around(-10)]), [{ start: 1, end: 5 }]);
  assert.deepEqual(foldSpans(0, []), []);
});

test("消した行は、その前後 3 行ずつを残す", () => {
  // 5 行目の後ろで消した
  assert.deepEqual(foldSpans(20, [around(6, 5)]), [{ start: 1, end: 2 }, { start: 9, end: 20 }]);
});

test("すぐ上の、字下げの無い行を見出しにする", () => {
  const lines = ["function a() {", "  x", "}", "// c", "const b = {", "  y"];
  const at = (n: number) => lines[n - 1];
  assert.equal(headingAbove(at, 6), "const b = {");
  assert.equal(headingAbove(at, 4), "function a() {");
  assert.equal(headingAbove(at, 0), "");
});
