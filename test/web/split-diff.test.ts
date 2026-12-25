// 差分を左右に分けるときの、行の組み合わせのテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { splitDiff } from "../../src/web/features/changes/split-diff.ts";

test("変えた行は左右に並べ、余った消した行は右を空ける。変わる前の行番号も数える", () => {
  // 前: a b c d e f g    今: a B x d g（b・c → B・x、e・f を消す）の前に、先頭に 1 行足す
  const s = splitDiff({ added: [1, 3, 4], removed: [{ after: 2, lines: ["b", "c"], replacedBy: { start: 3, count: 2 } }, { after: 5, lines: ["e", "f"] }] }, 6);
  assert.deepEqual(s.oldOf, [0, 0, 1, 0, 0, 4, 7]);
  assert.deepEqual([...s.left], [[3, { after: 2, index: 0, old: 2 }], [4, { after: 2, index: 1, old: 3 }]]);
  assert.deepEqual([...s.extra], [[5, [{ after: 5, index: 0, old: 5 }, { after: 5, index: 1, old: 6 }]]]);
});

test("消した行のほうが多ければ、余りは代わりの行の後ろ。先頭で消した行は 0 の後ろ", () => {
  const s = splitDiff({ added: [1], removed: [{ after: 0, lines: ["a", "b", "c"], replacedBy: { start: 1, count: 1 } }] }, 2);
  assert.deepEqual(s.left.get(1), { after: 0, index: 0, old: 1 });
  assert.deepEqual(s.extra.get(1)!.map((r) => r.old), [2, 3]);
  assert.equal(s.oldOf[2], 4);
  assert.deepEqual([...splitDiff({ added: [], removed: [{ after: 0, lines: ["a"] }] }, 1).extra.keys()], [0]);
});

test("足した行のほうが多ければ、余りの左は空く", () => {
  const s = splitDiff({ added: [1, 2], removed: [{ after: 0, lines: ["a"], replacedBy: { start: 1, count: 2 } }] }, 3);
  assert.ok(s.left.has(1) && !s.left.has(2));
  assert.deepEqual(s.oldOf, [0, 0, 0, 2]);
});
