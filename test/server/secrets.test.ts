// claude に読ませない場所の決まり。
import assert from "node:assert/strict";
import { test } from "node:test";
import { denyReadRules, isSecretPath } from "../../src/server/files/secrets.ts";

test("保存データの場所は、絶対パスの書き方（//）で、記録だけを読ませない（取り出したコードの worktrees は読める）", () => {
  const r = denyReadRules("/Users/x/.icv");
  assert.ok(r.includes("Read(//Users/x/.icv/projects/**)"));
  assert.ok(r.includes("Read(//Users/x/.icv/*.json)"));
  assert.ok(!r.some((x) => x.includes("worktrees") || x === "Read(/Users/x/.icv/**)"));
});

test("秘匿情報らしいファイル", () => {
  assert.equal(isSecretPath("a/.env"), true);
  assert.equal(isSecretPath("a/.env.example"), false);
  assert.equal(isSecretPath("keys/id_ed25519"), true);
});
