// 日本語訳を作り直して失敗しても、前の訳を出しておく。
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { call, makeApp, makeFolder, waitFor } from "./helpers.ts";

let env: ReturnType<typeof makeApp>;
let folder: string;
let id: string;
const api = (m: string, p: string, b?: unknown) => call(env.app.handler, m, p, b);
const ja = async () => (await api("GET", `/api/projects/${id}/ja?path=src/a.ts`)).body.ja;

before(async () => {
  env = makeApp();
  folder = makeFolder({ "src/a.ts": "const a = 1;\nconst b = 2;\n" });
  id = (await api("POST", "/api/projects", { path: folder })).body.project.id;
});
after(() => {
  delete process.env.ICV_FAKE_FAIL;
  env.close();
  rmSync(folder, { recursive: true, force: true });
});

test("作り直しに失敗しても、前の訳を古い訳として出す", async () => {
  await api("POST", `/api/projects/${id}/ja`, { path: "src/a.ts", grain: "fine" });
  const first = await waitFor(async () => ((await ja()).status === "done" ? await ja() : null));
  assert.equal(first.blocks.length, 2);
  assert.equal(first.grain, "fine");

  writeFileSync(join(folder, "src/a.ts"), "const a = 1;\nconst b = 3;\n");
  process.env.ICV_FAKE_FAIL = "1";
  const started = (await api("POST", `/api/projects/${id}/ja`, { path: "src/a.ts", grain: "fine" })).body.ja;
  // 作っている間も前の訳がある
  if (started.status === "pending") {
    assert.equal(started.blocks.length, 2);
    assert.equal(started.stale, true);
    assert.match(started.progress, /^\d+\/1$/);
  }
  const failed = await waitFor(async () => ((await ja()).error ? await ja() : null));
  delete process.env.ICV_FAKE_FAIL;
  assert.equal(failed.status, "done");
  assert.equal(failed.stale, true);
  assert.equal(failed.blocks.length, 2);
  assert.ok(failed.error);
});
