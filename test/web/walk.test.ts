// 「たどる」の、進める先の決め方のテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FeatureInfo, FileSummary, ReadersResult } from "../../src/shared/types.ts";
import { nextSteps } from "../../src/web/features/walk/next-steps.ts";

const files = new Set(["api/index.ts", "api/app.ts", "api/routes/users.ts", "api/services/list.ts", "api/domain/user.ts", "api/lib/log.ts", "web/main.tsx", "web/routeTree.gen.ts", "web/routes/index.tsx", "web/api.ts"]);
const has = (p: string) => files.has(p);
const readers = {
  routes: [{ method: "GET", url: "/api/users", kind: "", desc: "", descFrom: "", file: "api/routes/users.ts", line: 3, service: null }],
  tables: [],
  screens: [],
  calls: { "web/api.ts": [{ method: "GET", url: "/api/users", from: "web/api.ts" }] },
  mounts: [{ at: "api/app.ts", line: 5, prefix: "/users", file: "api/routes/users.ts" }],
  notes: [],
} as unknown as ReadersResult;
const starts = [
  { id: "start:web/main.tsx", kind: "start", start: { hows: [], chain: [], mounts: [{ at: "web/routeTree.gen.ts", line: 2, prefix: "/", file: "web/routes/index.tsx", screen: true }] } },
] as unknown as FeatureInfo[];
const sum = (uses: { path: string; group: "follow" | "type" | "tool"; line: number; names?: string[] }[], impls: string[] = []) =>
  ({ uses: { files: uses.map((u) => ({ names: u.names ?? [], typeNames: [], ...u })), libs: [] }, impls }) as unknown as FileSummary;

test("たどる: 値として使うファイルを import の行の順に。型だけ・道具はたたむ", () => {
  const r = nextSteps("api/services/list.ts", { starts, readers, has, sum: sum([{ path: "api/lib/log.ts", group: "tool", line: 1 }, { path: "api/domain/user.ts", group: "follow", line: 2, names: ["User"] }]) });
  assert.deepEqual(r.nexts.map((n) => [n.how, n.path, n.label]), [["使う", "api/domain/user.ts", "User"]]);
  assert.deepEqual(r.more.map((n) => [n.how, n.path]), [["道具", "api/lib/log.ts"]]);
});

test("たどる: URL を登録するファイルからは URL を受けるファイルへ（import と同じなら 1 つにする）", () => {
  const r = nextSteps("api/app.ts", { starts, readers, has, sum: sum([{ path: "api/routes/users.ts", group: "follow", line: 2 }]) });
  assert.deepEqual(r.nexts.map((n) => [n.how, n.path, n.label]), [["URL を登録", "api/routes/users.ts", "/users"]]);
});

test("たどる: 画面の一覧のファイルからは画面へ、画面側の呼ぶ URL からは API へ。interface からは実装へ", () => {
  assert.deepEqual(nextSteps("web/routeTree.gen.ts", { starts, readers, has, sum: sum([]) }).nexts.map((n) => [n.how, n.path]), [["画面を登録", "web/routes/index.tsx"]]);
  const api = nextSteps("web/api.ts", { starts, readers, has, sum: sum([]) }).nexts;
  assert.deepEqual(api.map((n) => [n.how, n.path, n.label, n.line]), [["URL を呼ぶ", "api/routes/users.ts", "GET /api/users", 3]]);
  assert.deepEqual(nextSteps("api/domain/user.ts", { starts, readers, has, sum: sum([], ["api/services/list.ts"]) }).nexts.map((n) => [n.how, n.path]), [["実装", "api/services/list.ts"]]);
});
