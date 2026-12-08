// 参照の一覧の印（web/features/nav/ref-tags.ts）のテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { refTags } from "../../src/web/features/nav/ref-tags.ts";

test("定義・import・代入・使用を見分ける", () => {
  assert.deepEqual(refTags("export function applySummary(x) {", "applySummary"), { def: true, imp: false, write: false });
  assert.deepEqual(refTags('import { applySummary } from "./a";', "applySummary"), { def: false, imp: true, write: false });
  assert.deepEqual(refTags("  count = count + 1;", "count"), { def: false, imp: false, write: true });
  assert.deepEqual(refTags("  if (count === 1) run();", "count"), { def: false, imp: false, write: false });
  assert.deepEqual(refTags("  async execute(input: X) {", "execute"), { def: true, imp: false, write: false });
  assert.deepEqual(refTags("  await this.execute(input);", "execute"), { def: false, imp: false, write: false });
});
