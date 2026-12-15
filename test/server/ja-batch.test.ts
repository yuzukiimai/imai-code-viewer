// まとめて日本語化のテスト。偽の claude（test/fixtures/fake-claude.mjs）の使用量（ICV_FAKE_USAGE）で、止まるところも確かめる。
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { kindOf } from "../../src/server/learn/ja-batch-service.ts";
import { call, makeApp, makeFolder, waitFor } from "./helpers.ts";

let env: ReturnType<typeof makeApp>;
let folder: string;
let id: string;
const api = (m: string, p: string, b?: unknown) => call(env.app.handler, m, p, b);
const state = async () => (await api("GET", `/api/projects/${id}/ja-batch`)).body;
const later = Math.floor(Date.now() / 1000) + 3600;

before(async () => {
  delete process.env.ICV_FAKE_USAGE;
  env = makeApp();
  folder = makeFolder({
    "src/a.ts": "export const a = 1;\n",
    "src/b.ts": "export const b = 2;\n",
    "src/a.test.ts": "test();\n",
    "src/empty.ts": "",
    "src/long.ts": "x;\n".repeat(900),
    "README.md": "# 文書は訳さない\n",
    "package.json": "{}\n",
    "pnpm-lock.yaml": "lock\n",
  });
  id = (await api("POST", "/api/projects", { path: folder })).body.project.id;
});
after(() => {
  delete process.env.ICV_FAKE_USAGE;
  env.close();
  rmSync(folder, { recursive: true, force: true });
});

test("訳すファイルの種類", () => {
  assert.equal(kindOf("src/a.ts"), "code");
  assert.equal(kindOf("src/a.test.ts"), "test");
  assert.equal(kindOf("package.json"), "config");
  assert.equal(kindOf("README.md"), null);
  assert.equal(kindOf("pnpm-lock.yaml"), null);
  // .d.ts は手で書く型の定義なので訳す。自動で作られる .gen.ts は訳さない
  assert.equal(kindOf("types/x.d.ts"), "code");
  assert.equal(kindOf("src/routeTree.gen.ts"), null);
});

test("訳の無いファイルを、コード・テスト・設定の順に数える（Git でないフォルダは「変更」の向きが無い）", async () => {
  const s = await state();
  assert.deepEqual(s.modes, ["missing", "stale"]);
  assert.equal(s.counts.missing, 6);
  assert.equal(s.next, "src/a.ts");
  assert.equal(s.status, "idle");
});

test("使用量が上限の近くなら、訳し始める前に止まる", async () => {
  process.env.ICV_FAKE_USAGE = JSON.stringify({ unifiedWindows: { five_hour: { utilization: 0.95, resetsAt: later }, seven_day: { utilization: 0.2, resetsAt: later } } });
  // 使用量は claude を動かしたときに届く。まず 1 つ訳して、使用量を覚えさせる
  await api("POST", `/api/projects/${id}/ja`, { path: "src/a.ts", grain: "normal" });
  await waitFor(async () => (await api("GET", `/api/projects/${id}/ja?path=src/a.ts`)).body.ja.status === "done");
  const usage = JSON.parse(readFileSync(join(env.dataHome, "usage.json"), "utf8"));
  assert.equal(usage.fiveHour.utilization, 0.95);
  // 上の帯に出す使用量（プロジェクトによらず 1 つ）
  const top = (await api("GET", "/api/claude-usage")).body.usage;
  assert.equal(top.fiveHour.utilization, 0.95);
  assert.equal(top.sevenDay.utilization, 0.2);

  await api("POST", `/api/projects/${id}/ja-batch/start`, { mode: "missing" });
  const s = await waitFor(async () => {
    const x = await state();
    return x.status === "paused" ? x : null;
  });
  assert.match(s.reason, /5 時間の枠が 95%/);
  assert.equal(s.resetsAt, later);
  assert.equal(s.done, 0);
});

test("使用量が戻れば、残りから続けて全部訳す。空・長すぎるファイルは飛ばす", async () => {
  process.env.ICV_FAKE_USAGE = JSON.stringify({ unifiedWindows: { five_hour: { utilization: 0.1, resetsAt: later }, seven_day: { utilization: 0.2, resetsAt: later } } });
  // 使用量は claude を動かしたときに届くので、1 回訳して値を入れ替える
  await api("POST", `/api/projects/${id}/ja`, { path: "src/a.ts", grain: "normal" });
  await waitFor(async () => (await api("GET", `/api/projects/${id}/ja?path=src/a.ts`)).body.ja.status === "done");

  await api("POST", `/api/projects/${id}/ja-batch/start`, { mode: "missing" });
  const s = await waitFor(async () => {
    const x = await state();
    return x.status === "done" ? x : null;
  }, 20_000);
  assert.equal(s.done, 3, "b.ts・a.test.ts・package.json");
  assert.deepEqual(s.skipped, { "src/empty.ts": "空のファイル", "src/long.ts": "長すぎる（900 行）" });
  assert.equal(s.remaining, 0);
  assert.equal((await api("GET", `/api/projects/${id}/ja?path=package.json`)).body.ja.status, "done");
});

test("訳の古いファイルを数える。飛ばした記録は消せる", async () => {
  writeFileSync(join(folder, "src/b.ts"), "export const b = 3;\n");
  const s = await state();
  assert.equal(s.counts.stale, 1);
  const r = await api("POST", `/api/projects/${id}/ja-batch/reset`, {});
  assert.deepEqual(r.body.skipped, {});
  assert.equal(r.body.counts.missing, 2);
});
