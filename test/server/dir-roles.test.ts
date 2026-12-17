// 設計のページの「フォルダの役割」を、profile.json が無くても作る（shared/dir-roles.ts）のテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { autoDirRoles, underDir } from "../../src/shared/dir-roles.ts";
import { compileLayout } from "../../src/shared/layout.ts";

const FILES = [
  "package.json",
  "apps/api/package.json",
  "apps/api/src/routes/users.ts",
  "apps/api/src/routes/orders/index.ts",
  "apps/api/src/workers/mail/send.ts",
  "apps/api/src/domain/user.ts",
  "apps/web/package.json",
  "apps/web/src/routes/index.tsx",
  "apps/web/src/routes/users/$id.tsx",
  "apps/web/src/features/users/components/List.tsx",
  "apps/web/src/features/orders/components/Table.tsx",
  "apps/web/src/features/cart/components/Cart.tsx",
  "apps/web/src/features/cart/hooks/useCart.ts",
  "docker/web/Dockerfile",
  "docs/spec/users.md",
  "misc/notes.txt",
  ".github/workflows/ci.yml",
  "node_modules/x/index.js",
];

test("フォルダの役割を、名前と中のファイルから作る", () => {
  const rows = autoDirRoles(FILES, compileLayout());
  const role = (p: string) => rows.find((r) => r.path === p)?.cells[0] ?? "";
  // 直下は全部（分からなくても出す）。隠しフォルダ・node_modules は出さない
  assert.match(role("misc/"), /分からない/);
  assert.ok(!rows.some((r) => r.path.startsWith(".github") || r.path.startsWith("node_modules")));
  // モノレポの置き場所とパッケージの側
  assert.match(role("apps/"), /モノレポ/);
  assert.match(role("apps/api/"), /サーバー/);
  assert.match(role("apps/web/"), /画面の側/);
  // 深いフォルダは役割が始まる所だけ（routes/orders は出さない）
  assert.match(role("apps/api/src/routes/"), /URL を受ける所/);
  assert.equal(role("apps/api/src/routes/orders/"), "");
  assert.match(role("apps/api/src/workers/"), /裏で動く/);
  assert.equal(role("apps/api/src/workers/mail/"), "");
  // 中が .tsx の routes は画面。下のフォルダは出さない
  assert.match(role("apps/web/src/routes/"), /画面（routes）/);
  assert.equal(role("apps/web/src/routes/users/"), "");
  // 同じ形が 3 つ以上なら * でまとめる
  assert.match(role("apps/web/src/features/*/components/"), /3 か所/);
  assert.equal(role("apps/web/src/features/cart/components/"), "");
  assert.match(role("apps/web/src/features/cart/hooks/"), /hooks/);
  assert.match(role("docker/"), /コンテナ/);
  // docs の下の spec は文書のまま（テストではない）
  assert.match(role("docs/"), /文書/);
  assert.equal(role("docs/spec/"), "");
});

test("* の行に入るファイル", () => {
  assert.ok(underDir("a/features/*/components/", "a/features/x/components/B.tsx"));
  assert.ok(!underDir("a/features/*/components/", "a/features/x/y/components/B.tsx"));
  assert.ok(underDir("a/b/", "a/b/c.ts"));
  assert.ok(!underDir("a/b/", "a/bc/d.ts"));
});
