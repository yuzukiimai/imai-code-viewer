// 「Git」の差分の行（web/features/git/diff-rows.ts）のテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { gitDiffKey, parseGitDiffKey, toPairs, toRows } from "../../src/web/features/git/diff-rows.ts";

test("行番号を数え、左右に並べる（余りは反対側を空ける）", () => {
  const rows = toRows({ oldStart: 10, newStart: 20, title: "", lines: [" a", "-b", "-c", "+B", " d", "+e", "\\ No newline at end of file"] });
  assert.deepEqual(rows.map((r) => [r.kind, r.old, r.new]), [["same", 10, 20], ["del", 11, null], ["del", 12, null], ["add", null, 21], ["same", 13, 22], ["add", null, 23], ["note", null, null]]);
  assert.deepEqual(toPairs(rows).map(([a, b]) => [a?.text ?? null, b?.text ?? null]), [["a", "a"], ["b", "B"], ["c", null], ["d", "d"], [null, "e"]]);
});

test("差分のタブの名前", () => {
  assert.deepEqual(parseGitDiffKey(gitDiffKey("a:b/c.ts", true)), { path: "a:b/c.ts", staged: true });
  assert.equal(parseGitDiffKey("changes"), null);
});
