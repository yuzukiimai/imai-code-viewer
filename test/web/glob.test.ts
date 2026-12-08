// 検索の「対象」「除外」のパスの指定と、ファイルの種類。
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileKind } from "../../src/shared/file-kind.ts";
import { pathMatcher } from "../../src/shared/glob.ts";

test("パスの指定", () => {
  const m = pathMatcher("*.ts, docs")!;
  assert.equal(m("src/a.ts"), true);
  assert.equal(m("a.ts"), true);
  assert.equal(m("src/a.tsx"), false);
  assert.equal(m("docs/x/y.md"), true);
  assert.equal(m("src/docs/y.md"), true);
  assert.equal(m("mydocs/y.md"), false);
  const n = pathMatcher("src/web/**")!;
  assert.equal(n("src/web/a/b.ts"), true);
  assert.equal(n("src/server/a.ts"), false);
  const t = pathMatcher("*.test.ts")!;
  assert.equal(t("test/a.test.ts"), true);
  assert.equal(pathMatcher(" , "), null);
});

test("ファイルの種類", () => {
  assert.equal(fileKind("src/a.ts"), "code");
  assert.equal(fileKind("src/a.test.ts"), "test");
  assert.equal(fileKind("test/x.ts"), "test");
  assert.equal(fileKind("README.md"), "doc");
  assert.equal(fileKind("package.json"), "config");
  assert.equal(fileKind("pnpm-lock.yaml"), "noise");
  assert.equal(fileKind("dist/a.js"), "noise");
  assert.equal(fileKind("a.png"), "other");
  assert.equal(fileKind("vite.config.ts"), "config");
  assert.equal(fileKind(".github/workflows/ci.sh"), "config");
  assert.equal(fileKind("src/routeTree.gen.ts"), "noise");
  assert.equal(fileKind("docs/a.ts"), "doc");
  assert.equal(fileKind("src/types.d.ts"), "code");
});
