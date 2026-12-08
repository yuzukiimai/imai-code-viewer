// 日本語訳のまとまりを整える処理のテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { extractJson } from "../../src/server/claude/json-job.ts";
import { chunksOf, cleanBlocks, fillBlank, gapsOf } from "../../src/server/learn/ja-blocks.ts";

test("答えの範囲を正し、重なりを除く", () => {
  const b = cleanBlocks([{ start: 3, end: 9, ja: "c" }, { start: 1, end: 3, ja: "a" }, { start: 2, end: 2, ja: "x" }, { start: 4 }], 5);
  assert.deepEqual(b, [
    { start: 1, end: 3, ja: "a" },
    { start: 4, end: 5, ja: "c" },
  ]);
});

test("訳の抜けたコードの行を探す。空行・コメント・閉じ括弧は数えない", () => {
  const lines = ["const a = 1;", "", "// メモ", "f(a);", "}"];
  assert.deepEqual(gapsOf([{ start: 1, end: 1, ja: "a" }], lines), [[4, 4]]);
  assert.deepEqual(gapsOf([{ start: 1, end: 1, ja: "a" }, { start: 4, end: 4, ja: "f" }], lines), []);
});

test("隙間を前のまとまりにつなげる", () => {
  const lines = ["// 頭", "const a = 1;", "", "f(a);", "}"];
  const out = fillBlank([{ start: 2, end: 2, ja: "a" }, { start: 4, end: 4, ja: "f" }], lines);
  assert.deepEqual(out.map((b) => [b.start, b.end]), [[1, 3], [4, 5]]);
});

test("行を分ける", () => {
  assert.deepEqual(chunksOf(5, 2), [[1, 2], [3, 4], [5, 5]]);
});

test("答えの文から JSON を取り出す", () => {
  assert.deepEqual(extractJson('はい。\n```json\n[{"a":1}]\n```\n以上'), [{ a: 1 }]);
  assert.deepEqual(extractJson('前置き {"a":[1]} 後ろ'), { a: [1] });
  assert.throws(() => extractJson("JSON なし"));
});
