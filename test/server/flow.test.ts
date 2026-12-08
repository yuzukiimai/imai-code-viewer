// 処理の流れのテスト。TS は本物の言語サーバー（このアプリの TypeScript 7）を使う。
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import type { FlowStep } from "../../src/shared/types.ts";
import { call, makeApp, makeFolder } from "./helpers.ts";

const FILES = {
  "tsconfig.json": JSON.stringify({ compilerOptions: { strict: true, module: "nodenext", jsx: "react-jsx", allowImportingTsExtensions: true, noEmit: true } }),
  "src/routes.ts": `import { Hono } from "hono";
import { createUser } from "./service.ts";
export const app = new Hono()
  .post("/users", async (c) => {
    const body = await c.req.json();
    const u = await createUser(body.name);
    return c.json(u, 201);
  });
`,
  "src/service.ts": `import { repo } from "./container.ts";
/** ユーザーを作る */
export async function createUser(name: string) {
  check(name);
  return repo.insert(name);
}
const check = (name: string) => {
  if (!name) throw new Error("x");
};
`,
  "src/repo.ts": "export interface UserRepo {\n  insert(name: string): Promise<{ id: number }>;\n}\n",
  "src/repo-impl.ts": `import type { UserRepo } from "./repo.ts";
import { db, users } from "./db.ts";
export class DrizzleUserRepo implements UserRepo {
  async insert(name: string) {
    await db.insert(users).values({ name });
    return { id: 1 };
  }
}
`,
  "src/db.ts": 'import { pgTable, serial } from "drizzle-orm/pg-core";\nexport const db: any = {};\nexport const users = pgTable("users", { id: serial("id") });\n',
  "src/container.ts": 'import type { UserRepo } from "./repo.ts";\nimport { DrizzleUserRepo } from "./repo-impl.ts";\nexport const repo: UserRepo = new DrizzleUserRepo();\n',
  "src/routes2.ts": `import { Hono } from "hono";
import { DrizzleUserRepo } from "./repo-impl.ts";
import { AddUserService } from "./add-user.ts";
const svc = new AddUserService(new DrizzleUserRepo());
export const app2 = new Hono().post("/members", async (c) => c.json(await svc.execute("a")));
`,
  "src/add-user.ts": `import type { UserRepo } from "./repo.ts";
export class AddUserService {
  constructor(private readonly users: Pick<UserRepo, "insert">) {}
  async execute(name: string) {
    return this.users.insert(name);
  }
}
`,
  "src/web/routeTree.gen.ts": "// gen\n",
  "src/web/routes/users.tsx": `import { createFileRoute } from "@tanstack/react-router";
import { UserList } from "../user-list.tsx";
export const Route = createFileRoute("/users")({
  loader: () => loadUsers(),
  component: UsersPage,
});
async function loadUsers() {
  return fetch("/users", { method: "POST" });
}
/** 一覧の画面 */
function UsersPage() {
  return <UserList />;
}
`,
  "src/web/user-list.tsx": "export function UserList() {\n  const n = count();\n  return <div>{n}</div>;\n}\nconst count = () => 1;\n",
};

const flat = (s: FlowStep, d = 0): string[] => [`${"  ".repeat(d)}${s.role ? `[${s.role.split("（")[0]}] ` : ""}${s.name} ${s.path}:${s.line}${s.via ? ` via ${s.via}` : ""}`, ...s.children.flatMap((c) => flat(c, d + 1))];

describe("処理の流れ", () => {
  let env: ReturnType<typeof makeApp>;
  let folder: string;
  let id: string;
  const flow = async (start: string) => (await call(env.app.handler, "GET", `/api/projects/${id}/flow?start=${encodeURIComponent(start)}`)).body;

  before(async () => {
    folder = makeFolder(FILES);
    env = makeApp();
    id = (await call(env.app.handler, "POST", "/api/projects", { path: folder })).body.project.id;
  });
  after(() => {
    env.close();
    rmSync(folder, { recursive: true, force: true });
  });

  test("URL: 名前の無いルートの処理から、呼ぶ順にたどる。interface は実装へ。テーブルの読み書きを拾う", { timeout: 60_000 }, async () => {
    const r = await flow("POST /users");
    assert.equal(r.error, undefined);
    assert.deepEqual(flat(r.root), [
      "ルートの処理 src/routes.ts:4",
      "  createUser src/service.ts:3",
      "    check src/service.ts:7",
      "    DrizzleUserRepo.insert src/repo-impl.ts:4 via UserRepo",
    ]);
    const svc = r.root.children[0];
    assert.equal(svc.comment, "ユーザーを作る");
    assert.equal(svc.callLine, 6);
    assert.deepEqual(svc.children[1].db, [{ op: "INSERT（足す）", table: "users", line: 5 }]);
  });

  test("画面: loader・component から、置いている部品へ。サーバーを呼ぶ所は、その URL の流れへの鍵を付ける", { timeout: 60_000 }, async () => {
    const r = await flow("SCREEN /users");
    assert.deepEqual(flat(r.root), [
      "画面の入口 src/web/routes/users.tsx:3",
      "  [loader] loadUsers src/web/routes/users.tsx:7",
      "  [component] UsersPage src/web/routes/users.tsx:11",
      "    UserList src/web/user-list.tsx:1",
      "      count src/web/user-list.tsx:5",
    ]);
    assert.deepEqual(r.root.apis, []);
    assert.deepEqual(r.root.children[0].apis, [{ method: "POST", url: "/users", line: 8, route: "POST /users" }]);
  });

  test("できあがったツアーを保存する。同じテーマは置き換え、無いファイルのステップは捨てる", async () => {
    const save = (title: string) =>
      call(env.app.handler, "POST", `/api/projects/${id}/tours/built`, {
        topic: "処理の流れ: POST /users",
        title,
        overview: "o",
        steps: [{ path: "src/service.ts", startLine: 3, endLine: 99, title: "1", explanation: "e" }, { path: "nai.ts", startLine: 1, endLine: 1, title: "x", explanation: "" }],
      });
    await save("一回目");
    const r = await save("二回目");
    assert.equal(r.body.tour.steps.length, 1);
    assert.equal(r.body.tour.steps[0].endLine, 10);
    const list = (await call(env.app.handler, "GET", `/api/projects/${id}/tours`)).body.tours;
    assert.deepEqual(list.map((t: { title: string }) => t.title), ["二回目"]);
  });

  test("Pick<I, \"m\"> で受け取った部品のメソッドも、定義へで補って実装へ進む（呼び出し階層に出ないため）", { timeout: 60_000 }, async () => {
    const r = await flow("POST /members");
    assert.deepEqual(flat(r.root), [
      "ルートの処理 src/routes2.ts:5",
      "  AddUserService.execute src/add-user.ts:4",
      "    DrizzleUserRepo.insert src/repo-impl.ts:4 via UserRepo",
    ]);
  });

  test("無い入口", async () => {
    assert.match((await flow("GET /nai")).error, /見つかりません/);
  });
});
