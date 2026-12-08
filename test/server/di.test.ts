// ホバーの「部品の出どころ（DI）」のテスト。文字で読む所と、本物の言語サーバー（このアプリの TypeScript 7）で調べる所。
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import { ctorParamAt, splitArgs, unwrapType } from "../../src/server/lsp/di.ts";
import { call, makeApp, makeFolder } from "./helpers.ts";

test("カッコの中を一番外のカンマで分ける（型の < > と文字列の中は分けない）", () => {
  const t = 'f(a, new B<C, D>(1, 2), "x,y", (p) => p)';
  assert.deepEqual(splitArgs(t, 1).map((a) => a.text), ["a", "new B<C, D>(1, 2)", '"x,y"', "(p) => p"]);
});

test("コンストラクターの引数か、何番目か、型", () => {
  const t = "export class S {\n  constructor(\n    private readonly repo: Pick<IRepo, \"find\" | \"save\">,\n    log: Logger = console,\n  ) {}\n  run(repo: IRepo) {}\n}\n";
  const p = ctorParamAt(t, t.indexOf("repo:"))!;
  assert.equal(p.cls, "S");
  assert.equal(p.index, 0);
  assert.equal(p.name, "repo");
  assert.equal(p.type, 'Pick<IRepo, "find" | "save">');
  const l = ctorParamAt(t, t.indexOf("log:"))!;
  assert.equal(l.index, 1);
  assert.equal(l.type, "Logger");
  // メソッドの引数は違う
  assert.equal(ctorParamAt(t, t.lastIndexOf("repo")), null);
  const u = unwrapType(p.type);
  assert.equal(u.name, "IRepo");
  assert.equal(u.picked, "find・save");
  assert.equal(p.type.slice(u.at, u.at + u.name.length), "IRepo");
  assert.deepEqual(unwrapType("Record<Kind, Readonly<IRepo>>").keyed, "Kind");
});

describe("DI（言語サーバー）", () => {
  let env: ReturnType<typeof makeApp>;
  let folder: string;
  let id: string;
  const api = (p: string) => call(env.app.handler, "GET", `/api/projects/${id}${p}`);
  before(async () => {
    folder = makeFolder({
      "tsconfig.json": JSON.stringify({ compilerOptions: { strict: true, module: "nodenext" } }),
      "src/repo.ts": "export interface IRepo {\n  find(id: string): string;\n}\n",
      "src/repo-impl.ts": 'import type { IRepo } from "./repo.js";\nexport class PgRepo implements IRepo {\n  find(id: string) {\n    return id;\n  }\n}\n',
      "src/service.ts": 'import type { IRepo } from "./repo.js";\nexport class UserService {\n  constructor(private readonly repo: IRepo) {}\n  get(id: string) {\n    return this.repo.find(id);\n  }\n}\n',
      "src/container.ts": 'import { PgRepo } from "./repo-impl.js";\nimport { UserService } from "./service.js";\nexport const users = new UserService(\n  new PgRepo(),\n);\n',
      "src/service.test.ts": 'import { UserService } from "./service.js";\nconst s = new UserService({ find: (x) => x });\n',
    });
    env = makeApp();
    id = (await call(env.app.handler, "POST", "/api/projects", { path: folder })).body.project.id;
  });
  after(() => {
    env.close();
    rmSync(folder, { recursive: true, force: true });
  });

  test("this.repo のホバーに、渡している所・interface・実際に動くクラス・テストの数が出る", { timeout: 60_000 }, async () => {
    const h = await api("/nav/hover?path=src/service.ts&line=5&col=17");
    assert.equal(h.status, 200);
    const di = h.body.di;
    assert.ok(di, JSON.stringify(h.body));
    assert.equal(di.cls, "UserService");
    assert.equal(di.param, "repo");
    assert.deepEqual(di.sites, [{ path: "src/container.ts", line: 4, text: "new PgRepo()" }]);
    assert.equal(di.type.kind, "interface");
    assert.equal(di.type.name, "IRepo");
    assert.equal(di.type.path, "src/repo.ts");
    assert.deepEqual(di.impls, [{ name: "PgRepo", path: "src/repo-impl.ts", line: 2 }]);
    assert.equal(di.testSites, 1);
    // ほかの名前には出さない
    const g = await api("/nav/hover?path=src/service.ts&line=4&col=3");
    assert.equal(g.body.di, undefined);
  });
});
