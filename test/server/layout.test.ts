// 置き場所（層）・ファイルの名前の説明・テストの対・関係する文書の決まり（profile.json）のテスト。
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { compileLayout } from "../../src/shared/layout.ts";
import { call, makeApp, makeFolder } from "./helpers.ts";

test("置き場所は profile のものを先に、無ければ本体のよくあるもの。パスを短く見せる", () => {
  const l = compileLayout({
    layers: [
      { pattern: "^app/api/src/routes/", name: "routes", desc: "入口", color: "entry" },
      { pattern: "(", name: "壊れた正規表現", desc: "使わない" },
    ],
    fileRules: [{ pattern: "/handler\\.ts$", desc: "ルートの定義" }],
    packages: [{ name: "api", root: "app/api/src" }],
  });
  assert.equal(l.layerOf("app/api/src/routes/x/handler.ts")?.name, "routes");
  assert.equal(l.layerOf("app/api/src/routes/x/handler.ts")?.dir, "app/api/src/routes/x/");
  assert.equal(l.layerOf("test/a.test.ts")?.name, "テスト");
  assert.equal(l.layerOf("package.json")?.name, "リポジトリの直下");
  assert.equal(l.layerOf("src/x/y.ts"), null);
  assert.equal(l.fileRule("app/api/src/routes/x/handler.ts"), "ルートの定義");
  assert.match(l.fileRule("app/web/package.json"), /ライブラリ/);
  assert.equal(l.shortPath("app/api/src/routes/x.ts"), "api/routes/x.ts");
  assert.equal(l.shortPath("app/web/x.ts"), "app/web/x.ts");
});

let env: ReturnType<typeof makeApp>;
let folder: string;
let id: string;
const api = (m: string, p: string, b?: unknown) => call(env.app.handler, m, p, b);

before(async () => {
  env = makeApp();
  folder = makeFolder({
    "app/api/src/routes/users/handler.ts": 'import { list } from "../../services/users.ts";\nexport const h = list;\n',
    "app/api/src/services/users.ts": "export const list = () => [];\n",
    "app/api/tests/users.test.ts": "// 利用者の API のテスト\n",
    "docs/api-guide.md": "# api の書き方\n",
  });
  id = (await api("POST", "/api/projects", { path: folder })).body.project.id;
  writeFileSync(
    join(env.dataHome, "projects", id, "profile.json"),
    JSON.stringify({
      layers: [{ pattern: "^app/api/src/routes/", name: "routes", desc: "入口", color: "entry" }, { pattern: 1 }],
      packages: [{ name: "api", root: "app/api/src" }],
      testPairs: [{ src: "^app/api/src/routes/([^/]+)/", test: "app/api/tests/$1.test.ts" }],
      docs: { rules: [{ pattern: "^app/api/", doc: "docs/api-guide.md", why: "api の書き方の決まり" }] },
    }),
  );
});
after(() => {
  env.close();
  rmSync(folder, { recursive: true, force: true });
});

test("profile が無くても、レイヤードアーキテクチャのよくある名前のフォルダは層が分かる", () => {
  const l = compileLayout({});
  const arch = (p: string) => l.layerOf(p)?.arch ?? null;
  // presentation 層は、受けるものの違いを字でも分ける（画面・API・裏の処理）
  assert.equal(arch("app/api/src/routes/users/handler.ts"), "presentation 層（API）");
  assert.equal(arch("src/controllers/user.ts"), "presentation 層（API）");
  assert.equal(arch("src/middleware/auth.ts"), "presentation 層（API）");
  assert.equal(arch("src/workers/send-mail.ts"), "presentation 層（裏の処理）");
  assert.equal(arch("web/src/routes/index.tsx"), "presentation 層（画面）");
  assert.equal(arch("src/services/list-users.ts"), "application 層");
  assert.equal(arch("src/usecases/list-users.ts"), "application 層");
  assert.equal(arch("src/domain/user.ts"), "domain 層");
  // domain の中の repositories（約束）は domain、infrastructures の中は infrastructure
  assert.equal(arch("src/domain/repositories/user-repo.ts"), "domain 層");
  assert.equal(arch("src/infrastructures/repositories/user-repo.ts"), "infrastructure 層");
  assert.equal(arch("src/db/schema.ts"), "infrastructure 層");
  // 画面のルーターの routes は「画面」
  assert.equal(l.layerOf("web/src/routes/index.tsx")?.name, "画面（routes）");
  // テストは「テスト」のまま。よくある名前に合わなければ層は無い
  assert.equal(l.layerOf("src/services/__tests__/a.test.ts")?.name, "テスト");
  assert.equal(arch("src/components/Button.tsx"), null);
  assert.equal(arch("app/web/src/main.tsx"), null);
  // クラウドの設定（IaC）は、名前が infra でもアプリの層にしない
  for (const p of ["infra/lib/app-stack.ts", "infrastructure/main.tf", "packages/infra/src/stack.ts", "deploy/cdk/bin/app.ts", "ops/network.tf"]) {
    assert.equal(arch(p), null, p);
    assert.equal(l.layerOf(p)?.name, "インフラの設定（AWS などのクラウド）", p);
  }
});

test("profile の置き場所を返す（形の違うものは捨てる）", async () => {
  const r = await api("GET", `/api/projects/${id}/layout`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.layout.layers, [{ pattern: "^app/api/src/routes/", name: "routes", desc: "入口", color: "entry" }]);
  assert.deepEqual(r.body.layout.packages, [{ name: "api", root: "app/api/src" }]);
});

test("profile の testPairs で、テストと本体を行き来する（JS・TS 以外のテストでも）", async () => {
  const a = await api("GET", `/api/projects/${id}/file-summary?path=${encodeURIComponent("app/api/src/routes/users/handler.ts")}`);
  assert.deepEqual(a.body.summary.tests, ["app/api/tests/users.test.ts"]);
  const b = await api("GET", `/api/projects/${id}/file-summary?path=${encodeURIComponent("app/api/tests/users.test.ts")}`);
  assert.deepEqual(b.body.summary.testOf, ["app/api/src/routes/users/handler.ts"]);
});

test("関係する文書に、profile の docs.rules の文書が出る", async () => {
  const r = await api("GET", `/api/projects/${id}/related?path=${encodeURIComponent("app/api/src/services/users.ts")}`);
  assert.deepEqual(
    r.body.docs.map((d: any) => [d.path, d.title, d.reasons]),
    [["docs/api-guide.md", "api の書き方", ["api の書き方の決まり"]]],
  );
});
