// 画面の一部（用語集の項目・変更のまとめなど）への質問。画面に出ている文を Claude に渡す。
import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { call, makeApp, makeFolder, waitFor } from "./helpers.ts";

let env: ReturnType<typeof makeApp>;
let folder: string;
let id: string;
let log: string;
const api = (m: string, p: string, b?: unknown) => call(env.app.handler, m, p, b);

before(async () => {
  env = makeApp();
  log = join(env.dataHome, "fake.log");
  process.env.ICV_FAKE_LOG = log;
  folder = makeFolder({ "src/a.ts": "const a = 1;\n", "src/features/pay/index.ts": 'import "../../a.ts";\n' });
  id = (await api("POST", "/api/projects", { path: folder })).body.project.id;
});
after(() => {
  delete process.env.ICV_FAKE_LOG;
  env.close();
  rmSync(folder, { recursive: true, force: true });
});

test("用語集の項目への質問は、画面の名前と項目の文を渡す", async () => {
  const r = await api("POST", `/api/projects/${id}/threads`, { question: "これは何？", page: "home", secLabel: "用語「棚卸し」", secText: "棚卸し: 在庫を数える作業", path: "src/a.ts" });
  assert.equal(r.status, 200);
  const t = r.body.thread;
  assert.equal(t.page, "home");
  assert.equal(t.path, undefined);
  assert.equal(t.secLabel, "用語「棚卸し」");
  await waitFor(async () => (await api("GET", `/api/projects/${id}/threads`)).body.threads.find((x: { id: string; status: string }) => x.id === t.id)?.status === "done");
  const sent = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)).at(-1);
  assert.match(sent.prompt, /「全体への質問」画面/);
  assert.match(sent.prompt, /棚卸し: 在庫を数える作業/);
  assert.match(sent.prompt, /これは何？/);
});

test("地図の画面の段落への質問: 目印（sec）とどの地図か（ref）を覚え、機能の地図なら、その機能のまとめを渡す", async () => {
  const r = await api("POST", `/api/projects/${id}/threads`, { question: "この箱は？", page: "map", ref: "feature:pay", sec: "p:支払いの機能", secLabel: "支払いの機能", secText: "支払いの機能の説明" });
  assert.equal(r.status, 200);
  const t = r.body.thread;
  assert.deepEqual([t.page, t.ref, t.sec], ["map", "feature:pay", "p:支払いの機能"]);
  await waitFor(async () => (await api("GET", `/api/projects/${id}/threads`)).body.threads.find((x: { id: string; status: string }) => x.id === t.id)?.status === "done");
  const sent = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)).at(-1);
  assert.match(sent.prompt, /地図の画面.*機能「feature:pay」の地図/);
  assert.match(sent.prompt, /支払いの機能の説明/);
  assert.match(sent.prompt, /この機能のまとめ[\s\S]*src\/features\/pay\/index\.ts[\s\S]*src\/a\.ts/);
});
