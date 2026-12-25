// import のつながりと「このファイルは何か」のテスト（ファイルは手で作った一覧から読む）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { createCodeService, scanImports } from "../../src/server/code/code-service.ts";
import { createResolver, libName, parseJsonc } from "../../src/server/code/resolve.ts";
import { outlineTs } from "../../src/shared/syntax/outline.ts";
import { outlinePlain } from "../../src/shared/syntax/plain-outline.ts";

const files = (m: Record<string, string>) => ({
  list: () => Object.keys(m),
  has: (p: string) => p in m,
  read: (p: string) => (p in m ? { text: m[p]! } : { error: "ない", status: 404 }),
  listIgnored: () => ({ files: [], capped: false }),
  listed: () => false,
  readBytes: () => ({ error: "ない", status: 404 }), locate: () => ({ error: "ない", status: 404 }),
});

test("tsconfig はコメントと最後のカンマを許して読む", () => {
  assert.deepEqual(parseJsonc('{\n // c\n "a": "x//y", /* b */ "b": [1,2,],\n}'), { a: "x//y", b: [1, 2] });
});

test("import の書き方をファイルの場所に直す（相対・.js→.ts・index・tsconfig の paths・パッケージ・別名）", () => {
  const m: Record<string, string> = {
    "web/tsconfig.json": '{ "extends": "./tsconfig.base.json", "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
    "web/tsconfig.base.json": "{}",
    "web/src/a.ts": "",
    "web/src/lib/index.ts": "",
    "web/src/b.tsx": "",
    "packages/common/package.json": '{ "name": "@my/common", "main": "src/index.ts" }',
    "packages/common/src/index.ts": "",
    "packages/common/src/util.ts": "",
    "app/x.ts": "",
  };
  const r = createResolver(Object.keys(m), (p) => m[p] ?? null, { "~/": "app/" });
  assert.equal(r.resolve("web/src/b.tsx", "./a.js"), "web/src/a.ts");
  assert.equal(r.resolve("web/src/b.tsx", "./lib"), "web/src/lib/index.ts");
  assert.equal(r.resolve("web/src/b.tsx", "@/a"), "web/src/a.ts");
  // tsconfig のフォルダの外では、その paths を使わない
  assert.equal(r.resolve("app/x.ts", "@/a"), null);
  assert.equal(r.resolve("web/src/a.ts", "@my/common"), "packages/common/src/index.ts");
  assert.equal(r.resolve("web/src/a.ts", "@my/common/util"), "packages/common/src/util.ts");
  assert.equal(r.resolve("web/src/a.ts", "~/x"), "app/x.ts");
  assert.equal(r.resolve("web/src/a.ts", "react"), null);
  assert.equal(libName("@tanstack/react-router/x"), "@tanstack/react-router");
  assert.equal(libName("node:fs"), "node:fs");
});

test("文字から import を集める（型だけ・import()・new URL のワーカー・implements）", () => {
  const s = scanImports(
    [
      'import type { A } from "./a";',
      'import { type B, type C } from "./b";',
      'import { type D, e } from "./d";',
      'export * from "./f";',
      'const x = "not from";',
      'const m = await import("./lazy");',
      'new Worker(new URL("./w.ts", import.meta.url));',
      'import { IRepo } from "./repo";',
      "export class Impl implements IRepo { run() {} }",
      "interface Svc { run(): void }",
    ].join("\n"),
  );
  assert.deepEqual(
    s.edges.map((e) => `${e.spec}${e.typeOnly ? " 型" : ""}`),
    ["./a 型", "./b 型", "./d", "./f", "./repo", "./lazy", "./w.ts"],
  );
  assert.deepEqual(s.implements, [{ name: "IRepo", spec: "./repo" }]);
  assert.deepEqual([...s.behavior].sort(), ["Impl", "Svc"]);
});

test("中にあるもの・import・中心の export を読む", () => {
  const o = outlineTs(
    "src/user-service.ts",
    [
      "// 利用者を扱う。",
      'import { db } from "./db";',
      'import type { User } from "./types";',
      "",
      "/** 利用者を作る */",
      "export function createUserService(n: number) {",
      "  return { get: () => db.find(n) };",
      "}",
      "class Inner { constructor(private a: string) {} async load() {} }",
      "export type Opts = { a: string };",
      "export const LIMIT = 3;",
    ].join("\n"),
  );
  assert.equal(o.comment, "利用者を扱う。");
  assert.equal(o.main?.name, "createUserService");
  assert.deepEqual(
    o.decls.map((d) => `${d.kind} ${d.name}${d.exported ? " 外" : ""}`),
    ["関数 createUserService 外", "クラス Inner", "型 Opts 外", "定数 LIMIT 外"],
  );
  assert.deepEqual(o.decls[1]!.members?.map((m) => `${m.kind} ${m.name}`), ["コンストラクター constructor", "メソッド load"]);
  assert.deepEqual(
    o.imports.map((i) => `${i.spec}:${i.names.join(",")}:${i.typeNames.join(",")}`),
    ["./db:db:", "./types:User:User"],
  );
});

test("JS・TS 以外は、先頭のコメントと目次", () => {
  const md = outlinePlain("docs/a.md", "# 題\n\nはじめの **段落**。\n\n## 次\n```\n# 中\n```\n");
  assert.equal(md.comment, "はじめの 段落。");
  assert.deepEqual(md.outline.map((o) => `${o.depth}:${o.label}`), ["0:題", "1:次"]);
  const y = outlinePlain("compose.yaml", "# 開発用の構成\nservices:\n  db:\n    image: x\n  web:\nvolumes:\n");
  assert.equal(y.comment, "開発用の構成");
  assert.deepEqual(y.outline.map((o) => o.label), ["services", "db", "web", "volumes"]);
});

test("ファイルの帯: 使っているものを仕分け、使われている所・テスト・本体を出す", () => {
  const m: Record<string, string> = {
    "src/svc.ts": [
      "// 仕事をする。",
      'import { helper } from "./lib/helper";',
      'import type { Shape } from "./types";',
      'import type { Repo } from "./repo";',
      'import { run } from "./run";',
      'import { z } from "zod";',
      "export function svc(r: Repo, s: Shape) { return run(helper(r, s)); }",
    ].join("\n"),
    "src/lib/helper.ts": "export const helper = (a: unknown, b: unknown) => [a, b];",
    "src/types.ts": "export type Shape = { a: 1 };",
    "src/repo.ts": "export interface Repo { find(id: string): void }",
    "src/run.ts": "export const run = (x: unknown) => x;",
    "src/main.ts": 'import { svc } from "./svc";',
    "src/svc.test.ts": 'import { svc } from "./svc";\nimport { run } from "./run";',
    "README.md": "# 題\n\n説明。\n",
  };
  const code = createCodeService({ files: files(m), profile: () => ({}) });
  const s = code.summary("src/svc.ts", m["src/svc.ts"]!);
  assert.equal(s.kind, "ts");
  assert.equal(s.comment, "仕事をする。");
  const g = Object.fromEntries(s.uses!.files.map((f) => [f.path, f.group]));
  assert.deepEqual(g, { "src/lib/helper.ts": "tool", "src/types.ts": "type", "src/repo.ts": "follow", "src/run.ts": "follow" });
  assert.deepEqual(s.uses!.files.find((f) => f.path === "src/repo.ts")!.parts, ["Repo"]);
  assert.deepEqual(s.uses!.libs.map((l) => l.name), ["zod"]);
  assert.deepEqual(
    s.importLines!.map((l) => `${l.from}:${l.group}`),
    ["2:tool", "3:type", "4:follow", "5:follow", "6:lib"],
  );
  assert.deepEqual(s.usedBy, ["src/main.ts", "src/svc.test.ts"]);
  assert.deepEqual(s.tests, ["src/svc.test.ts"]);
  assert.deepEqual(code.summary("src/svc.test.ts", m["src/svc.test.ts"]!).testOf, ["src/svc.ts"]);
  const md = code.summary("README.md", m["README.md"]!);
  assert.equal(md.kind, "plain");
  assert.equal(md.comment, "説明。");

  // ファイルが変わったら、読み直す
  m["src/other.ts"] = 'import { svc } from "./svc";';
  code.filesChanged(["src/other.ts"]);
  assert.deepEqual(code.summary("src/svc.ts", m["src/svc.ts"]!).usedBy, ["src/main.ts", "src/other.ts", "src/svc.test.ts"]);
});

test("Python・シェルの目次は、def・class と関数", () => {
  assert.deepEqual(outlinePlain("a.py", "class A:\n    def run(self):\n        pass\nasync def main():\n").outline.map((o) => `${o.depth}:${o.label}`), ["0:A", "1:run", "0:main"]);
  assert.deepEqual(outlinePlain("a.sh", "#!/bin/sh\nbuild() {\n}\nfunction clean {\n}\n").outline.map((o) => o.label), ["build", "clean"]);
});

test("機能: 入口から import と interface の実装をたどり、置き場所の順・入口からの近さで並べる。テストは最後", () => {
  const m: Record<string, string> = {
    "api/routes/users/handler.ts": 'import { listUsers } from "../../services/list-users";\nexport const h = listUsers;',
    "api/services/list-users.ts": 'import type { IUserRepo } from "../domain/user-repo";\nimport { rule } from "../domain/rule";\nexport const listUsers = (r: IUserRepo) => rule(r.all());',
    "api/domain/user-repo.ts": "export interface IUserRepo { all(): string[] }",
    "api/domain/rule.ts": "export const rule = (x: string[]) => x;",
    "api/infra/user-repo-db.ts": 'import type { IUserRepo } from "../domain/user-repo";\nexport class Db implements IUserRepo { all() { return []; } }',
    "api/container.ts": 'import { h } from "./routes/users/handler";\nimport { Db } from "./infra/user-repo-db";',
    "api/services/list-users.test.ts": 'import { listUsers } from "./list-users";',
    "api/routes/items/handler.ts": "export const h = 1;",
  };
  const profile = {
    layers: [
      { pattern: "^api/routes/", name: "入口", desc: "" },
      { pattern: "^api/services/", name: "仕事の手順", desc: "" },
      { pattern: "^api/domain/", name: "決まり", desc: "" },
      { pattern: "^api/infra/", name: "実装", desc: "" },
    ],
    features: [{ kind: "api", label: "api の機能", group: "^api/routes/([^/]+)/", traverse: "down" as const }],
  };
  const code = createCodeService({ files: files(m), profile: () => profile });
  const f = code.features();
  assert.deepEqual(f.map((x) => x.id), ["api:items", "api:users"]);
  const users = f.find((x) => x.name === "users")!;
  assert.deepEqual(
    users.order.map((o) => `${o.sec} ${o.path}`),
    [
      "ここから読む（機能の入口） api/routes/users/handler.ts",
      "仕事の手順 api/services/list-users.ts",
      "決まり api/domain/rule.ts",
      "決まり api/domain/user-repo.ts",
      "実装 api/infra/user-repo-db.ts",
      "実例（テスト。動き方を確かめている） api/services/list-users.test.ts",
    ],
  );
  // profile が無ければ、features/・modules/ のフォルダごと
  const plain = createCodeService({ files: files({ "src/features/a/x.ts": 'import "../../lib/u";', "src/lib/u.ts": "" }), profile: () => ({}) });
  assert.deepEqual(plain.features().map((x) => [x.id, x.files]), [["feature:a", ["src/features/a/x.ts", "src/lib/u.ts"]]]);
});

test("起動の入口を、scripts・bin・Dockerfile・compose・シェル・new Worker・vite から探す", () => {
  const m: Record<string, string> = {
    "pnpm-lock.yaml": "",
    "package.json": JSON.stringify({ name: "x", bin: { x: "bin/x.mjs" }, scripts: { start: "node dist/server/main.js", dev: "vite", all: "pnpm start" } }, null, 2),
    "vite.config.ts": 'export default { root: "web" };',
    "web/index.html": '<script type="module" src="/main.tsx"></script>',
    "web/main.tsx": "",
    "bin/x.mjs": "",
    "src/server/main.ts": 'new Worker(new URL("./job.js", import.meta.url));',
    "src/server/job.ts": "",
    "tools/Dockerfile": "FROM node AS run\nCMD [\"node\", \"seed.js\"]",
    "tools/seed.ts": "",
    "compose.yaml": "services:\n  api:\n    command: pnpm start\n",
    "scripts/go.sh": "#!/bin/sh\n# node no.js\ntsx scripts/once.ts\n",
    "scripts/once.ts": "",
  };
  const code = createCodeService({ files: files(m), profile: () => ({}) });
  const e = Object.fromEntries(code.entries().map((x) => [x.path, x.hows.map((h) => h.label)]));
  assert.deepEqual(e, {
    "src/server/main.ts": ["pnpm start（ルート）", "pnpm all（ルート）", "compose の api（pnpm start）"],
    "web/main.tsx": ["pnpm dev（ルート）"],
    "bin/x.mjs": ["コマンド x（package.json の bin）"],
    "tools/seed.ts": ["tools/Dockerfile の CMD（run）"],
    "scripts/once.ts": ["go.sh の tsx"],
    "src/server/job.ts": ["別のスレッド（main.ts の new Worker）"],
  });
});

test("ほかのパッケージの scripts を呼ぶもの（pnpm --filter・-F・yarn workspace）も、呼ぶ側の名前で出す", () => {
  const m: Record<string, string> = {
    "pnpm-lock.yaml": "",
    "package.json": JSON.stringify({ scripts: { dev: "pnpm --filter @my/api dev", "dev:web": "pnpm -F ./app/web run serve", up: "yarn workspace @my/api dev", all: "pnpm --filter=* dev" } }),
    "app/api/package.json": JSON.stringify({ name: "@my/api", scripts: { dev: "tsx src/main.ts" } }),
    "app/api/src/main.ts": "",
    "app/web/package.json": JSON.stringify({ name: "@my/web", scripts: { serve: "node server.js" } }),
    "app/web/server.ts": "",
  };
  const code = createCodeService({ files: files(m), profile: () => ({}) });
  const e = Object.fromEntries(code.entries().map((x) => [x.path, x.hows.map((h) => h.label)]));
  assert.deepEqual(e, {
    "app/api/src/main.ts": ["pnpm dev（app/api）", "pnpm dev（ルート）", "pnpm up（ルート）", "pnpm all（ルート）"],
    "app/web/server.ts": ["pnpm serve（app/web）", "pnpm dev:web（ルート）"],
  });
});

test("入口からの道: 使う側を近い順にさかのぼる。型だけは遠く、実装からは interface へ。層のつながり", () => {
  const m: Record<string, string> = {
    "package.json": JSON.stringify({ scripts: { start: "node src/main.ts" } }),
    "src/main.ts": 'import { handle } from "./routes/users";\nhandle();',
    "src/routes/users.ts": 'import { listUsers } from "../services/list";\nexport const handle = () => listUsers();',
    "src/routes/admin.ts": "",
    "src/services/list.ts": 'import type { Repo } from "../domain/repo";\nexport function listUsers(r?: Repo) {}',
    "src/domain/repo.ts": "export interface Repo { all(): void }",
    "src/infra/db.ts": 'import type { Repo } from "../domain/repo";\nexport class Db implements Repo { all() {} }',
  };
  const profile = {
    entries: [{ kind: "api", label: "URL を受ける", pattern: "^src/routes/" }],
    layers: [
      { pattern: "^src/routes/", name: "routes", desc: "" },
      { pattern: "^src/services/", name: "services", desc: "" },
      { pattern: "^src/domain/", name: "domain", desc: "" },
      { pattern: "^src/infra/", name: "infra", desc: "" },
    ],
  };
  const code = createCodeService({ files: files(m), profile: () => profile });
  const r = code.entryPaths("src/infra/db.ts");
  assert.equal(r.entry, null);
  assert.deepEqual(
    r.paths.map((p) => [p.entry.kind, p.steps.map((s) => `${s.via ?? ""}:${s.path}${s.calls.map((c) => ` ${c.name}@${c.line}`).join("")}`)]),
    [
      ["api", [":src/routes/users.ts", "import:src/services/list.ts listUsers@2", "type:src/domain/repo.ts Repo@1", "impl:src/infra/db.ts"]],
    ],
  );
  assert.deepEqual(
    code.entryPaths("src/services/list.ts").layerChain.map((c) => [c.name, c.here, c.items.map((i) => `${i.dir} ${i.path}`)]),
    [
      ["routes", false, ["up src/routes/users.ts"]],
      ["services", true, []],
      ["domain", false, ["down src/domain/repo.ts"]],
      ["infra", false, ["down src/infra/db.ts"]],
    ],
  );
  assert.equal(code.entryPaths("src/routes/users.ts").entry?.kindLabel, "URL を受ける");
});

test("入口からの道: 同じ入口から、別のファイルを通って届く道（近い順に 2 本まで）", () => {
  const m: Record<string, string> = {
    "src/routes/users.ts": 'import { a } from "../services/a";\nimport { b } from "../services/b";\nexport const h = () => [a(), b()];',
    "src/services/a.ts": 'import { q } from "../db/q";\nexport const a = () => q();',
    "src/services/b.ts": 'import { q } from "../db/q";\nexport const b = () => q();',
    "src/db/q.ts": "export const q = () => 1;",
  };
  const profile = { entries: [{ kind: "api", label: "URL を受ける", pattern: "^src/routes/" }] };
  const code = createCodeService({ files: files(m), profile: () => profile });
  const [p] = code.entryPaths("src/db/q.ts").paths;
  assert.deepEqual(p?.steps.map((s) => s.path), ["src/routes/users.ts", "src/services/a.ts", "src/db/q.ts"]);
  assert.deepEqual(p?.alts?.map((a) => a.map((s) => s.path)), [["src/routes/users.ts", "src/services/b.ts", "src/db/q.ts"]]);
  // 別の道でも、前の段が呼んでいる関数を付ける
  assert.deepEqual(p?.alts?.[0]?.[1]?.calls.map((c) => c.name), ["b"]);
});

test("組み立て役がつなぐもの: どの機能にも入らないファイルを、同じ文で渡している機能に入れる。設定を渡すだけのものは入れない", () => {
  const m: Record<string, string> = {
    "api/container.ts": [
      'import { ReceiveTriggers } from "./services/triggers/receive.js";',
      'import { startWorker } from "./workers/w1/client.js";',
      'import { makeConn } from "./db/conn.js";',
      "const conn = makeConn();",
      "const w = startWorker(conn);",
      "new ReceiveTriggers(conn).subscribe(",
      "  (t) => w.submit(t),",
      ");",
    ].join("\n"),
    "api/services/triggers/receive.ts": 'import { Sub } from "../../repo/sub.ts";\nexport class ReceiveTriggers { subscribe(f) {} }',
    "api/repo/sub.ts": "export class Sub {}",
    "api/db/conn.ts": "export const makeConn = () => 1;",
    "api/workers/w1/client.ts": "export const startWorker = (c) => ({ submit(t) {} });",
    "api/workers/w2/client.ts": "export const x = 1;",
  };
  const profile = {
    assembly: ["^api/container\\.ts$"],
    features: [{ kind: "worker", label: "ワーカー", group: "^api/workers/([^/]+)/", within: "^api/(?!workers/)", traverse: "down" as const }],
  };
  const f = createCodeService({ files: files(m), profile: () => profile }).features();
  const w1 = f.find((x) => x.id === "worker:w1")!;
  assert.deepEqual(w1.files, ["api/repo/sub.ts", "api/services/triggers/receive.ts", "api/workers/w1/client.ts"]);
  assert.deepEqual(w1.handoffs, [{ via: "api/container.ts", line: 6, from: "api/services/triggers/receive.ts", to: ["api/workers/w1/client.ts"], calls: ["subscribe", "submit"] }]);
  assert.equal(f.find((x) => x.id === "worker:w2")!.handoffs, undefined);
});

test("起動の入口: URL・画面を登録するファイルで流れが止まらず、登録する URL・画面まで出す", () => {
  const m: Record<string, string> = {
    "package.json": JSON.stringify({ scripts: { start: "node api/index.ts", dev: "node web/main.tsx" } }),
    "api/index.ts": 'import { app } from "./app";\napp.listen();',
    "api/app.ts": 'import { Hono } from "hono";\nimport users from "./features/users/handler";\nimport health from "./routes/health";\nexport const app = new Hono();\napp.route("/users", users);\napp.route("/health", health);',
    "api/features/users/handler.ts": 'import { Hono } from "hono";\nexport default new Hono().get("/", (c) => c);',
    "api/routes/health.ts": 'import { Hono } from "hono";\nexport default new Hono().get("/", (c) => c);',
    "web/main.tsx": 'import { routeTree } from "./src/routeTree.gen";\nrouteTree;',
    "web/src/routeTree.gen.ts": 'import { Route as rootRoute } from "./routes/__root";\nimport { Route as IndexRoute } from "./routes/index";\nimport { Route as PostsRoute } from "./routes/posts.$id";\nexport const routeTree = rootRoute;',
    "web/src/routes/__root.tsx": "export const Route = {};",
    "web/src/routes/index.tsx": "export const Route = {};",
    "web/src/routes/posts.$id.tsx": "export const Route = {};",
  };
  const code = createCodeService({ files: files(m), profile: () => ({}) });
  const start = (p: string) => code.features().find((f) => f.id === `start:${p}`)!.start!;
  const api = start("api/index.ts");
  assert.deepEqual(api.chain.map((c) => c.path), ["api/index.ts", "api/app.ts"]);
  assert.deepEqual(api.mounts.map((x) => [x.prefix, x.file, x.feature ?? null]), [
    ["/users", "api/features/users/handler.ts", "feature:users"],
    // 名前がファイルの場所に合う機能が無ければ、機能に結び付けない
    ["/health", "api/routes/health.ts", null],
  ]);
  const web = start("web/main.tsx");
  assert.deepEqual(web.chain.map((c) => c.path), ["web/main.tsx", "web/src/routeTree.gen.ts"]);
  assert.deepEqual(web.mounts.map((x) => [x.prefix, x.file, x.line, x.screen, x.feature]), [
    ["/", "web/src/routes/index.tsx", 2, true, "screen:/"],
    ["/posts/:id", "web/src/routes/posts.$id.tsx", 3, true, "screen:/posts/:id"],
  ]);
});

test("層のつながり: profile に layers が無くても、よくある層の名前で出す（当たるファイルの無い層は出さない）", () => {
  const m: Record<string, string> = {
    "src/routes/users.ts": 'import { listUsers } from "../services/list-users";\nlistUsers();',
    "src/services/list-users.ts": 'import type { User } from "../domain/user";\nimport { db } from "../db/index";\nexport function listUsers(): User[] { return db.all(); }',
    "src/domain/user.ts": "export type User = { id: string };",
    "src/db/index.ts": "export const db = { all: () => [] };",
  };
  const code = createCodeService({ files: files(m), profile: () => ({}) });
  assert.deepEqual(
    code.entryPaths("src/services/list-users.ts").layerChain.map((c) => [c.name, c.here, c.items.map((i) => `${i.dir} ${i.path}`)]),
    [
      ["URL を受ける所（routes・controllers）", false, ["up src/routes/users.ts"]],
      ["仕事の手順（services・usecases）", true, []],
      ["業務の決まり（domain）", false, ["down src/domain/user.ts"]],
      ["DB（接続・スキーマ）", false, ["down src/db/index.ts"]],
    ],
  );
});

test("機能: 起動の入口が組み立てるファイルと、別のパッケージへの型だけの import は通らない。呼ぶ URL の側からはたどる", () => {
  const m: Record<string, string> = {
    "package.json": JSON.stringify({ scripts: { start: "node api/src/index.ts" } }),
    "api/package.json": "{}",
    "web/package.json": "{}",
    "api/src/index.ts": 'import { app } from "./app";\nimport { container } from "./container";\napp.listen(container);',
    "api/src/app.ts": 'import { Hono } from "hono";\nimport users from "./routes/users/handler";\nimport health from "./routes/health/handler";\nexport const app = new Hono().basePath("/api");\napp.route("/users", users);\napp.route("/health", health);\nexport type AppType = typeof app;',
    "api/src/container.ts": 'import { listUsers } from "./services/list-users";\nimport { checkHealth } from "./services/check-health";\nexport const container = { listUsers, checkHealth };',
    "api/src/routes/users/handler.ts": 'import { Hono } from "hono";\nimport { listUsers } from "../../services/list-users";\nexport default new Hono().get("/", (c) => c.json(listUsers()));',
    "api/src/routes/health/handler.ts": 'import { Hono } from "hono";\nimport { checkHealth } from "../../services/check-health";\nexport default new Hono().get("/", (c) => c.json(checkHealth()));',
    "api/src/services/list-users.ts": 'import type { User } from "../domain/user";\nexport function listUsers(): User[] { return []; }',
    "api/src/services/check-health.ts": "export function checkHealth() { return 'ok'; }",
    "api/src/domain/user.ts": "export type User = { id: string };",
    "web/src/lib/api-client.ts": 'import type { AppType } from "../../../api/src/app";\nimport { hc } from "hono/client";\nexport const client = hc<AppType>("/");',
    "web/src/features/users/list.ts": 'import { client } from "../../lib/api-client";\nexport const load = () => client.api.users.$get();',
  };
  const code = createCodeService({ files: files(m), profile: () => ({}) });
  const f = code.features().find((x) => x.id === "feature:users")!;
  // app.ts・container.ts を通って health へ広がらない。呼ぶ URL（/api/users）を受ける側は、domain までたどる
  assert.deepEqual(f.files, ["api/src/domain/user.ts", "api/src/routes/users/handler.ts", "api/src/services/list-users.ts", "web/src/features/users/list.ts", "web/src/lib/api-client.ts"]);
  assert.deepEqual(f.order[0], { path: "web/src/features/users/list.ts", sec: "ここから読む（機能の入口）" });
  assert.deepEqual(f.calls, [{ method: "GET", url: "/api/users", file: "api/src/routes/users/handler.ts" }]);
});

test("たどる: 呼ぶ順（使っている行の順）に並べ、行き先の定義の行を出す。interface の実装（DI で渡るもの）へも進める。URL の登録・呼ぶ URL", () => {
  const m: Record<string, string> = {
    "package.json": JSON.stringify({ scripts: { start: "node api/index.ts" } }),
    "api/index.ts": 'import { app } from "./app";\napp.listen();',
    "api/app.ts": 'import { Hono } from "hono";\nimport users from "./routes/users";\nexport const app = new Hono().basePath("/api");\napp.route("/users", users);',
    "api/routes/users.ts": [
      'import { Hono } from "hono";',
      'import { log } from "../lib/log";',
      'import type { ListUsers } from "../services/list-users";',
      'import { check } from "./check";',
      "export const make = (s: ListUsers) =>",
      '  new Hono().get("/", (c) => {',
      "    check(c);",
      "    log('x');",
      "    return c.json(s.run());",
      "  });",
    ].join("\n"),
    "api/routes/check.ts": "export function check(c: unknown) {}",
    "api/lib/log.ts": "export const log = (s: string) => {};",
    "api/services/list-users.ts": 'import type { UserRepo } from "../domain/user-repo";\n\nexport class ListUsers {\n  constructor(private repo: UserRepo) {}\n  run() { return this.repo.all(); }\n}',
    "api/domain/user-repo.ts": "export interface UserRepo { all(): string[] }",
    "api/infra/user-repo-db.ts": 'import type { UserRepo } from "../domain/user-repo";\n\nexport class UserRepoDb implements UserRepo { all() { return []; } }',
    "web/api.ts": 'import { client } from "./client";\nexport const load = () =>\n  client.api.users.$get();',
    "web/client.ts": "export const client: any = {};",
  };
  const code = createCodeService({ files: files(m), profile: () => ({}) });
  const show = (p: string) => code.walk(p).nexts.map((n) => [n.at ?? null, n.how, n.path, n.line ?? null]);
  assert.deepEqual(show("api/app.ts"), [[4, "URL を登録", "api/routes/users.ts", null]]);
  // 呼ぶ順（check 7 行目 → ListUsers 5 行目より後ろではなく、使っている行の順）。道具（log）はたたむ
  assert.deepEqual(show("api/routes/users.ts"), [
    [5, "使う", "api/services/list-users.ts", 3],
    [7, "使う", "api/routes/check.ts", 1],
  ]);
  assert.deepEqual(code.walk("api/routes/users.ts").more.map((n) => [n.how, n.path]), [["道具", "api/lib/log.ts"]]);
  // interface を使う所から、DI で渡る実装へ直に進める
  assert.deepEqual(show("api/services/list-users.ts"), [
    [4, "約束（interface）", "api/domain/user-repo.ts", 1],
    [4, "DI で渡る実装", "api/infra/user-repo-db.ts", 3],
  ]);
  // interface からは実装へ
  assert.deepEqual(show("api/domain/user-repo.ts"), [[null, "実装", "api/infra/user-repo-db.ts", 3]]);
  // 画面側の呼ぶ URL から、受けるファイルへ（使っている行も）
  const web = code.walk("web/api.ts").nexts.find((n) => n.how === "URL を呼ぶ");
  assert.deepEqual(web && [web.at, web.path, web.label], [3, "api/routes/users.ts", "GET /api/users"]);
});

test("AWS CDK: cdk.json の app を入口にし、cdk.json と並ぶ lib/ は道具にせず、たどる先にする", () => {
  const m: Record<string, string> = {
    "infra/cdk.json": '{\n  "app": "pnpm exec tsx bin/app.ts"\n}',
    "infra/bin/app.ts": 'import { AppStack } from "../lib/app-stack";\nnew AppStack();',
    "infra/lib/app-stack.ts": 'import { Network } from "./network";\nexport class AppStack {\n  net = new Network();\n}',
    "infra/lib/network.ts": "export class Network {}",
    "api/main.ts": 'import { fmt } from "./lib/fmt";\nfmt();',
    "api/lib/fmt.ts": "export const fmt = () => {};",
  };
  const code = createCodeService({ files: files(m), profile: () => ({}) });
  const start = code.features().find((f) => f.kind === "start" && f.name === "infra/bin/app.ts");
  assert.ok(start?.start?.hows.some((h) => h.file === "infra/cdk.json"));
  assert.deepEqual(code.walk("infra/bin/app.ts").nexts.map((n) => [n.at, n.path]), [[2, "infra/lib/app-stack.ts"]]);
  assert.deepEqual(code.walk("infra/lib/app-stack.ts").nexts.map((n) => n.path), ["infra/lib/network.ts"]);
  // cdk.json の無い lib/ は、前と同じく道具
  assert.deepEqual(code.walk("api/main.ts").more.map((n) => [n.how, n.path]), [["道具", "api/lib/fmt.ts"]]);
});

test("機能: 呼ぶ URL でつながらない、ほかのパッケージの名前の合うファイル（ワーカーなど）も入れる。名前の長い機能を優先し、その先へはたどらない", () => {
  const m: Record<string, string> = {
    "web/package.json": "{}",
    "api/package.json": "{}",
    "web/src/features/summary/panel.tsx": "export const Panel = () => null;",
    "web/src/features/summary-admin/page.tsx": "export const Page = () => null;",
    "api/src/workers/summary/summarize-call.ts": 'import { db } from "../../db/client";\nexport const run = () => db;',
    "api/src/domain/call-summary.ts": "export type CallSummary = {};",
    "api/src/routes/summary-admin.ts": "export const r = 1;",
    "api/src/db/client.ts": "export const db = 1;",
    "api/src/lib/summary-format.ts": "export const f = 1;",
  };
  const code = createCodeService({ files: files(m), profile: () => ({}) });
  const f = code.features().find((x) => x.id === "feature:summary")!;
  assert.deepEqual(f.files.filter((p) => p.startsWith("api/")).sort(), ["api/src/domain/call-summary.ts", "api/src/workers/summary/summarize-call.ts"]);
  const a = code.features().find((x) => x.id === "feature:summary-admin")!;
  assert.deepEqual(a.files.filter((p) => p.startsWith("api/")), ["api/src/routes/summary-admin.ts"]);
});

test("「たどる」の API 側の機能: routes/・services/・workers/ のフォルダごと。同じ名前はまとめ、画面の .tsx・テストは入口にしない。ツリーの機能には出さない", () => {
  const m: Record<string, string> = {
    "api/routes/users/handler.ts": 'import { listUsers } from "../../services/users/list";\nexport const h = () => listUsers();',
    "api/services/users/list.ts": "export const listUsers = () => [];",
    "api/workers/report/run.ts": "export const run = () => 1;",
    "api/workers/report/run.test.ts": 'import { run } from "./run";\nrun();',
    "web/routes/users/index.tsx": "export const Page = () => null;",
  };
  const code = createCodeService({ files: files(m), profile: () => ({}) });
  const f = code.apiFeatures();
  assert.deepEqual(f.map((x) => x.id), ["api:report", "api:users"]);
  const users = f.find((x) => x.id === "api:users")!;
  assert.deepEqual(users.order[0], { path: "api/routes/users/handler.ts", sec: "ここから読む（機能の入口）" });
  assert.ok(!users.files.includes("web/routes/users/index.tsx"));
  assert.deepEqual(f.find((x) => x.id === "api:report")!.order[0], { path: "api/workers/report/run.ts", sec: "ここから読む（機能の入口）" });
  assert.ok(!code.features().some((x) => x.kind === "api"));
});
