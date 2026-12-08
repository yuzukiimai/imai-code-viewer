// 行の変更履歴（git blame）。
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { call, makeApp, makeFolder } from "./helpers.ts";

let env: ReturnType<typeof makeApp>;
let folder: string;
let id: string;
const api = (m: string, p: string) => call(env.app.handler, m, p);

before(async () => {
  env = makeApp();
  folder = makeFolder({ "src/a.ts": "const a = 1;\n" }, { git: true });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "二つ目", "-m", "本文です"], { cwd: folder });
  appendFileSync(join(folder, "src/a.ts"), "const b = 2;\n");
  id = (await call(env.app.handler, "POST", "/api/projects", { path: folder })).body.project.id;
});
after(() => {
  env.close();
  rmSync(folder, { recursive: true, force: true });
});

test("コミットした行は、最後に変えたコミットを返す", async () => {
  const r = await api("GET", `/api/projects/${id}/blame?path=src/a.ts&line=1`);
  assert.equal(r.status, 200);
  assert.equal(r.body.subject, "init");
  assert.equal(r.body.author, "t");
  assert.equal(r.body.fileCommits, 1);
  assert.match(r.body.hash, /^[0-9a-f]{10}$/);
});

test("コミットしていない行は uncommitted", async () => {
  const r = await api("GET", `/api/projects/${id}/blame?path=src/a.ts&line=2`);
  assert.equal(r.body.uncommitted, true);
});

test("無いファイルは 404", async () => {
  const r = await api("GET", `/api/projects/${id}/blame?path=nai.ts&line=1`);
  assert.equal(r.status, 404);
});
