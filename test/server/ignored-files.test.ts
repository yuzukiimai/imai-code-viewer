// .gitignore で外したファイル（ツリーの「外したファイルも」）のテスト。
import assert from "node:assert/strict";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { createFileSource } from "../../src/server/files/file-source.ts";
import { isIgnoredSecretPath } from "../../src/server/files/secrets.ts";
import { call, makeApp, makeFolder } from "./helpers.ts";

let env: ReturnType<typeof makeApp>;
let folder: string;
let id: string;
const api = (m: string, p: string, b?: unknown) => call(env.app.handler, m, p, b);
const put = (p: string, text = "x\n") => {
  mkdirSync(dirname(join(folder, p)), { recursive: true });
  writeFileSync(join(folder, p), text);
};

before(async () => {
  folder = makeFolder({ "src/a.ts": "export const a = 1;\n", ".gitignore": "dist/\nnode_modules/\n*.log\n.env*\nlocal/\nlink.txt\n" }, { git: true });
  put("dist/app.js", "needle();\n");
  put("dist/deep/index.html", "<p>hi</p>\n");
  put("dist/node_modules/y.js");
  put("node_modules/x/index.js");
  put("src/debug.log");
  put("new/untracked.ts");
  put("new/b.log");
  put(".env");
  put("dist/.ENV");
  put("local/terraform.tfvars");
  put("local/secrets/a.txt");
  put("local/note.txt", "memo\n");
  symlinkSync("/etc/hosts", join(folder, "link.txt"));
  symlinkSync("/etc", join(folder, "dist/etc"));
  env = makeApp();
  id = (await api("POST", "/api/projects", { path: folder })).body.project.id;
});
after(() => {
  env.close();
  rmSync(folder, { recursive: true, force: true });
});

test("外したファイルだけが出る。秘匿ファイル・node_modules・リンクは出ない", async () => {
  const r = await api("GET", `/api/projects/${id}/ignored-files`);
  assert.deepEqual(r.body, {
    files: ["dist/app.js", "dist/deep/index.html", "local/note.txt", "new/b.log", "src/debug.log"],
    capped: false,
  });
});

test("ふだんの一覧と検索には混ざらない", async () => {
  const r = await api("GET", `/api/projects/${id}/files`);
  assert.deepEqual([...r.body.files].sort(), [".gitignore", "new/untracked.ts", "src/a.ts"]);
  const s = await api("GET", `/api/projects/${id}/search?q=needle`);
  assert.equal(s.status, 200);
  assert.ok(!JSON.stringify(s.body).includes("dist/app.js"));
});

test("外したファイルを開ける。隠したものは開けない", async () => {
  const p = encodeURIComponent("dist/app.js");
  assert.equal((await api("GET", `/api/projects/${id}/file?path=${p}`)).body.text, "needle();\n");
  for (const x of ["file-summary", "related", "entry-paths", "walk"]) {
    assert.equal((await api("GET", `/api/projects/${id}/${x}?path=${p}`)).status, 200, x);
  }
  for (const x of [".env", "dist/.ENV", "DIST/app.js", "local/terraform.tfvars", "local/secrets/a.txt", "node_modules/x/index.js", "link.txt", "dist/etc/hosts", "dist/../.env", "/etc/hosts"]) {
    assert.equal((await api("GET", `/api/projects/${id}/file?path=${encodeURIComponent(x)}`)).status, 404, x);
  }
});

test("外したファイルに質問・メモ・読んだ印を付けられる", async () => {
  const t = await api("POST", `/api/projects/${id}/threads`, { path: "dist/app.js", startLine: 1, endLine: 1, question: "これは？" });
  assert.equal(t.status, 200, JSON.stringify(t.body));
  const n = await api("POST", `/api/projects/${id}/notes`, { path: "dist/app.js", startLine: 1, endLine: 1, text: "メモ" });
  assert.equal(n.status, 200, JSON.stringify(n.body));
});

test("HTML のプレビューには、外したファイルを返さない", async () => {
  assert.equal((await api("GET", `/api/projects/${id}/site/dist/deep/index.html`)).status, 404);
  assert.equal((await api("GET", `/api/projects/${id}/site/dist/app.js`)).status, 404);
});

test("保存データの場所は出さない。git でないフォルダは空", () => {
  const git = createFileSource(folder, { isGit: true, maxFileBytes: 1000, dataHome: join(folder, "local") });
  assert.ok(!git.listIgnored().files.some((f) => f.startsWith("local/")));
  assert.equal(git.has("local/note.txt"), false);
  assert.deepEqual(createFileSource(folder, { isGit: false, maxFileBytes: 1000 }).listIgnored(), { files: [], capped: false });
});

test("外したファイルは、秘匿情報らしい名前を広めに隠す", () => {
  for (const p of [".envrc", "prod.env", "a/terraform.tfstate.backup", "api_token.txt", ".aws/config", "Server.PEM"]) assert.ok(isIgnoredSecretPath(p), p);
  for (const p of ["dist/main.js", "dist/tokenizer.js", "coverage/index.html", ".env.example", "environment.ts"]) assert.ok(!isIgnoredSecretPath(p), p);
});
