// PDF の中を探す（pdf-find.ts）
import assert from "node:assert/strict";
import { test } from "node:test";
import { findInPage, piecesFor } from "../../src/web/features/viewer/pdf-find.ts";

test("PDF を探す: 大文字・小文字は区別せず、文字のかたまりをまたいでも当たる", () => {
  const strs = ["在庫の", "棚卸", "しをする。", "Stock ", "stock"];
  assert.deepEqual(findInPage(3, strs, "棚卸し"), [{ page: 3, start: 3, end: 6 }]);
  assert.deepEqual(
    findInPage(1, strs, "STOCK").map((h) => h.start),
    [10, 16],
  );
  assert.deepEqual(findInPage(1, strs, ""), []);
  // 空白・改行は無いものとして比べる（選んだ文には改行が入り、PDF の文字の空白は見た目とずれる）。位置は元の文字の中
  assert.deepEqual(findInPage(2, ["在庫 の", "棚卸"], "在庫の\n棚 卸"), [{ page: 2, start: 0, end: 6 }]);
  // 重ならないように数える
  assert.equal(findInPage(1, ["aaaa"], "aa").length, 2);
});

test("PDF を探す: 色を付ける切れ目は、かたまりごとに分ける", () => {
  const strs = ["在庫の", "棚卸", "しをする。"];
  const hits = findInPage(1, strs, "の棚卸し");
  assert.deepEqual(piecesFor(strs, hits), [
    [
      { text: "在庫", mark: -1 },
      { text: "の", mark: 0 },
    ],
    [{ text: "棚卸", mark: 0 }],
    [
      { text: "し", mark: 0 },
      { text: "をする。", mark: -1 },
    ],
  ]);
  // 当たりの無いかたまりは null。1 つのかたまりに当たりが 2 つ
  assert.deepEqual(piecesFor(["xx", "abab"], findInPage(1, ["xx", "abab"], "ab")), [
    null,
    [
      { text: "ab", mark: 0 },
      { text: "ab", mark: 1 },
    ],
  ]);
});
