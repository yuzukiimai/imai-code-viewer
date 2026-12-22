// PR/MR の指摘の場所と、指摘への質問の結びつけのテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReviewThread, Thread } from "../../src/shared/types.ts";
import { questionsByReview, reviewLabel, reviewLines, reviewPlace, reviewQuestionPlace, reviewText } from "../../src/web/features/changes/review-place.ts";

const review = (x: Partial<ReviewThread>): ReviewThread => ({ id: "r1", resolvable: true, resolved: false, url: "", notes: [{ author: "花子", at: "", body: "直して" }], path: "src/a.ts", line: 5, side: "new", ...x });
const thread = (x: Partial<Thread>): Thread => ({ id: "q", createdAt: "", messages: [], status: "done", page: "changes", ...x });

test("コードの中で出す行", () => {
  assert.deepEqual(reviewLines(review({ startLine: 3 })), { start: 3, end: 5 });
  assert.deepEqual(reviewLines(review({ outdated: true, near: 8 })), { start: 8, end: 8 });
  assert.equal(reviewLines(review({ outdated: true })), null);
  assert.deepEqual(reviewLines(review({ side: "old", near: 2 })), { start: 2, end: 2 });
  // 消したファイルは、変わる前の行のまま
  assert.deepEqual(reviewLines(review({ side: "old" }), true), { start: 5, end: 5 });
  assert.equal(reviewLines(review({ line: undefined })), null);
});

test("Claude に渡す文に、場所と行番号付きのコードを入れる", () => {
  const s = reviewText(review({ excerpt: { start: 4, lines: ["a", "b"], from: 5, to: 5 } }));
  assert.match(s, /場所: src\/a\.ts:5/);
  assert.match(s, /^ {2}4 \| a\n> 5 \| b$/m);
  assert.match(s, /花子: 直して$/);
});

test("質問を指摘に結びつける。前に付けた質問（review の無いもの）は、渡した文で見分ける", () => {
  const a = review({});
  const b = review({ id: "r2", notes: [{ author: "太郎", at: "", body: "なぜ" }] });
  const label = reviewLabel(a);
  const now = thread({ id: "now", secLabel: label, review: "r2" });
  const before = thread({ id: "before", secLabel: label, file: "src/a.ts", snippet: "指摘した行のコード:\nx\n\n花子: 直して" });
  const other = thread({ id: "other", secLabel: "変更のまとめ", snippet: "花子: 直して" });
  const gone = thread({ id: "gone", secLabel: label, review: "無い" });
  const m = questionsByReview([now, before, other, gone], [a, b]);
  assert.deepEqual([...m].map(([k, v]) => [k, v.map((t) => t.id)]), [["r2", ["now"]], ["r1", ["before"]]]);
  assert.equal(reviewQuestionPlace(now), reviewPlace(a));
  assert.equal(reviewQuestionPlace(other), null);
});
