// 行の単位の差分のテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { lineDiff, pairChanged, type DiffRow } from "../../src/web/lib/line-diff.ts";

/** git の差分のような文字にする（" a"・"-a"・"+a"） */
const show = (a: string[], b: string[], rows: DiffRow[]) =>
  rows.map((r) => (r.kind === "same" ? ` ${a[r.a]}` : r.kind === "del" ? `-${a[r.a]}` : `+${b[r.b]}`));

test("同じ行・消した行・足した行。消した行を先に出す", () => {
  const a = ["import type { A } from './a';", "", "function f(x: number) {", "  return x;", "}"];
  const b = ["", "function f(x) {", "  return x;", "}"];
  assert.deepEqual(show(a, b, lineDiff(a, b)), ["-import type { A } from './a';", " ", "-function f(x: number) {", "+function f(x) {", "   return x;", " }"]);
});

test("同じなら全部 same、片方が空なら全部 del か add", () => {
  assert.ok(lineDiff(["a", "b"], ["a", "b"]).every((r) => r.kind === "same"));
  assert.deepEqual(show(["a"], [], lineDiff(["a"], [])), ["-a"]);
  assert.deepEqual(show([], ["b"], lineDiff([], ["b"])), ["+b"]);
});

test("行の番号は、それぞれの文章の中の番号", () => {
  const rows = lineDiff(["x", "a", "y"], ["a", "z", "y"]);
  assert.deepEqual(rows, [
    { kind: "del", a: 0 },
    { kind: "same", a: 1, b: 0 },
    { kind: "add", b: 1 },
    { kind: "same", a: 2, b: 2 },
  ]);
});

test("消した行と足した行を、前から順に組にする", () => {
  const a = ["a1", "a2", "s", "a3"];
  const b = ["b1", "s", "b3", "b4"];
  const rows = lineDiff(a, b);
  assert.deepEqual([...pairChanged(rows)], [
    [0, 0],
    [3, 2],
  ]);
});
