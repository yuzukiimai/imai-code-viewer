// 読み手（URL・テーブル・画面・画面が呼ぶ URL）のテスト（ファイルは手で作った一覧から読む）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { createCodeService } from "../../src/server/code/code-service.ts";
import { readAll, urlMatch } from "../../src/server/code/readers.ts";
import { createResolver } from "../../src/server/code/resolve.ts";
import type { Readers } from "../../src/server/projects/profile.ts";

const read = (m: Record<string, string>, readers: Readers = {}) =>
  readAll({ list: Object.keys(m), read: (p) => m[p] ?? null, resolver: createResolver(Object.keys(m), (p) => m[p] ?? null, {}), readers });

test("Hono: .route でつないだ接頭辞と basePath を足し、service のコメントを説明にする", () => {
  const r = read({
    "src/app.ts": 'import { Hono } from "hono";\nimport { users } from "./routes/users.ts";\nexport const app = new Hono().basePath("/api").route("/users", users);\n',
    "src/routes/users.ts": [
      'import { Hono } from "hono";',
      'import { getUserService } from "../services/get-user.service.ts";',
      "export const users = new Hono()",
      '  .get("/", (c) => c.json([]))',
      "  // 1 人を返す",
      '  .get("/:id", (c) => getUserService.execute(c))',
      '  .post("/", zValidator("json", createUserSchema), (c) => c.json({}, 201));',
    ].join("\n"),
    "src/services/get-user.service.ts": "/** ユーザーを 1 人読む */\nexport class GetUserService {}\n",
  });
  const urls = r.routes.map((x) => `${x.method} ${x.url}`);
  assert.deepEqual(urls, ["GET /api/users", "POST /api/users", "GET /api/users/:id"].sort((a, b) => a.split(" ")[1]!.localeCompare(b.split(" ")[1]!) || a.localeCompare(b)));
  const one = r.routes.find((x) => x.url === "/api/users/:id")!;
  assert.equal(one.desc, "ユーザーを 1 人読む");
  assert.equal(one.service?.path, "src/services/get-user.service.ts");
  assert.equal(one.line, 6);
  const post = r.routes.find((x) => x.method === "POST")!;
  assert.equal(post.descFrom, "URL から作った説明");
  assert.deepEqual(post.inputs, [{ where: "json", schema: "createUserSchema" }]);
  assert.deepEqual(post.statuses, [201]);
  assert.deepEqual(one.statuses, [200]);
});

test("Express: app.use でつないだ router の接頭辞と、SSE", () => {
  const r = read({
    "server.js": 'import express from "express";\nimport api from "./api.js";\nconst app = express();\napp.use("/v1", api);\n',
    "api.js": 'import { Router } from "express";\nconst r = Router();\nr.get("/items", (q, s) => s.json([]));\nr.get("/events", (q, s) => { s.setHeader("Content-Type", "text/event-stream"); });\nexport default r;\n',
  });
  assert.deepEqual(r.routes.map((x) => `${x.method} ${x.url} ${x.kind}`), ["GET /v1/events SSE", "GET /v1/items "]);
});

test("テーブル: Drizzle の列・主キー・参照と、Prisma の model", () => {
  const r = read({
    "db/schema.ts": [
      'import { pgTable, text, uuid } from "drizzle-orm/pg-core";',
      "// ユーザー",
      'export const users = pgTable("users", {',
      '  id: uuid("id").primaryKey(),',
      "  // 表示名",
      "  displayName: text().notNull().unique(),",
      '  createdAt: timestamp("created_at").defaultNow(),',
      "});",
      'export const posts = pgTable("posts", {',
      '  id: uuid("id").primaryKey(),',
      '  authorId: uuid("author_id").references(() => users.id),',
      "});",
      'export const role = pgEnum("role", ["admin", "member"]);',
    ].join("\n"),
    "prisma/schema.prisma": 'model Item {\n  id Int @id\n  name String?\n  owner User @relation(fields: [ownerId], references: [id])\n  tags Tag[]\n  @@map("items")\n}\n',
  });
  const users = r.tables.find((x) => x.name === "users")!;
  assert.equal(users.comment, "ユーザー");
  assert.deepEqual(users.columns.map((c) => [c.name, c.column, c.pk, c.notNull, c.unique, c.hasDefault, c.comment]), [
    ["id", "id", true, true, false, false, ""],
    ["displayName", "display_name", false, true, true, false, "表示名"],
    ["createdAt", "created_at", false, false, false, true, ""],
  ]);
  assert.deepEqual(r.enums, [{ name: "role", values: ["admin", "member"], file: "db/schema.ts", line: 13 }]);
  assert.deepEqual(r.tables.find((x) => x.name === "posts")!.columns[1]!.ref, { table: "users", col: "id" });
  const item = r.tables.find((x) => x.name === "items")!;
  assert.deepEqual(item.columns.map((c) => `${c.name}:${c.notNull}`), ["id:true", "name:false", "owner:true"]);
});

test("画面: TanStack Router（routeTree.gen.ts で見つける）と Next.js の app/", () => {
  const t = read({
    "web/src/routeTree.gen.ts": "",
    "web/src/routes/__root.tsx": "",
    "web/src/routes/index.tsx": "// はじめの画面\n",
    "web/src/routes/posts.$id.tsx": "",
    "web/src/routes/_auth/settings.tsx": "",
  });
  assert.deepEqual(t.screens.map((x) => [x.url, x.layout]), [
    ["（すべての画面の外枠）", true],
    ["/", false],
    ["/posts/:id", false],
    ["/settings", false],
  ]);
  assert.equal(t.screens[1]!.comment, "はじめの画面");
  const n = read({ "next.config.js": "", "app/page.tsx": "", "app/(shop)/items/[id]/page.tsx": "", "app/layout.tsx": "" });
  assert.deepEqual(n.screens.map((x) => x.url), ["/", "/（外枠）", "/items/:id"]);
});

test("画面が呼ぶ URL: Hono の RPC と、文字の URL", () => {
  const m = {
    "api/app.ts": 'import { Hono } from "hono";\nexport const app = new Hono().get("/api/users/:id", (c) => c).post("/api/posts", (c) => c);\n',
    "web/a.tsx": 'const r = await client.api.users[":id"].$get({ param: { id } });\n',
    "web/b.tsx": 'await fetch(`/api/posts`, { method: "POST" });\nconst x = "/";\n',
  };
  const r = read(m);
  assert.deepEqual(r.calls["web/a.tsx"], [{ method: "GET", url: "/api/users/:id", from: "web/a.tsx" }]);
  assert.deepEqual(r.calls["web/b.tsx"], [{ method: "POST", url: "/api/posts", from: "web/b.tsx" }]);
  assert.ok(urlMatch("/api/users/:p", "/api/users/:id"));
  assert.ok(!urlMatch("/api/users", "/api/users/:id"));
});

test("機能: 画面は呼ぶ URL のファイルと service から、その先もたどる。テーブルは使う側へたどる", () => {
  const m: Record<string, string> = {
    "src/routeTree.gen.ts": "",
    "src/routes/users.tsx": 'import { useUsers } from "../hooks/use-users.ts";\n',
    "src/hooks/use-users.ts": 'export const useUsers = () => client.api.users.$get();\n',
    "api/routes.ts": 'import { Hono } from "hono";\nimport { listUsersService } from "./list-users.service.ts";\nexport const app = new Hono().get("/api/users", () => listUsersService.execute());\n',
    "api/list-users.service.ts": 'import { users } from "./schema.ts";\nexport class ListUsersService { run() { return users; } }\n',
    "api/schema.ts": 'export const users = pgTable("users", {\n  id: uuid("id").primaryKey(),\n});\n',
  };
  const code = createCodeService({
    files: { list: () => Object.keys(m), has: (p) => p in m, read: (p) => (p in m ? { text: m[p]! } : { error: "ない", status: 404 }), listIgnored: () => ({ files: [], capped: false }), listed: () => false, readBytes: () => ({ error: "ない", status: 404 }), locate: () => ({ error: "ない", status: 404 }) },
    profile: () => ({}),
  });
  const fs = code.features();
  const screen = fs.find((x) => x.id === "screen:/users")!;
  assert.deepEqual(screen.files, ["api/list-users.service.ts", "api/routes.ts", "api/schema.ts", "src/hooks/use-users.ts", "src/routes/users.tsx"]);
  // 読む順: 画面の側が先、API の側が後
  assert.deepEqual(screen.order.map((o) => o.path), ["src/routes/users.tsx", "src/hooks/use-users.ts", "api/routes.ts", "api/list-users.service.ts", "api/schema.ts"]);
  const table = fs.find((x) => x.id === "table:users")!;
  assert.deepEqual(table.files, ["api/list-users.service.ts", "api/routes.ts", "api/schema.ts"]);
});

test("機能: テーブルは、定義のファイルからはたどらない（ほかのテーブルだけを使うファイルは入れない）", () => {
  const m: Record<string, string> = {
    "api/schema.ts": 'export const users = pgTable("users", {\n  id: uuid("id").primaryKey(),\n});\nexport const posts = pgTable("posts", {\n  id: uuid("id").primaryKey(),\n});\n',
    "api/users-repo.ts": 'import { users } from "./schema.ts";\nexport const listUsers = () => users;\n',
    "api/posts-repo.ts": 'import { posts } from "./schema.ts";\nexport const listPosts = () => posts;\n',
  };
  const code = createCodeService({
    files: { list: () => Object.keys(m), has: (p) => p in m, read: (p) => (p in m ? { text: m[p]! } : { error: "ない", status: 404 }), listIgnored: () => ({ files: [], capped: false }), listed: () => false, readBytes: () => ({ error: "ない", status: 404 }), locate: () => ({ error: "ない", status: 404 }) },
    profile: () => ({}),
  });
  const table = code.features().find((x) => x.id === "table:users")!;
  assert.deepEqual(table.files, ["api/schema.ts", "api/users-repo.ts"]);
});

test("テーブルの読み書きを見分ける（Drizzle と Prisma）", async () => {
  const { tableOpsOf } = await import("../../src/server/code/code-service.ts");
  assert.deepEqual(tableOpsOf("db.select().from(users); db.update(users).set({})", "users").sort(), ["書き換える", "読む"].sort());
  assert.deepEqual(tableOpsOf("prisma.user.findMany(); user.create({})", "user"), ["読む", "足す"]);
  assert.deepEqual(tableOpsOf("const x = usersTable;", "users"), []);
});
