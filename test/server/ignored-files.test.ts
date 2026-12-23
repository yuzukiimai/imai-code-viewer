// .gitignore で外したファイル（ツリーの「外したファイルも」）のテスト。
import assert from "node:assert/strict";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { createFileSource } from "../../src/server/files/file-source.ts";
import { isIgnoredSecretPath } from "../../src/server/files/secrets.ts";
import { ignoredScope } from "../../src/server/routes/site.ts";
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

test("ふつうの HTML のプレビューには、外したファイルを返さない", async () => {
  assert.equal((await api("GET", `/api/projects/${id}/site/dist/deep/index.html`)).status, 404);
  assert.equal((await api("GET", `/api/projects/${id}/site/dist/app.js`)).status, 404);
});

test("外した HTML は、鍵のある URL でプレビューできる。読めるのは、その外したフォルダの中と、ふだんの一覧のものだけ", async () => {
  const get = (p: string) => api("GET", `/api/projects/${id}/${p}`);
  const k = await get("ignored-site?path=dist%2Fdeep%2Findex.html");
  assert.equal(k.status, 200);
  const base = `site-ignored/${k.body.key}`;
  const html = await get(`${base}/dist/deep/index.html`);
  assert.equal(html.body, "<p>hi</p>\n");
  assert.match(String(html.headers?.["content-security-policy"]), /^sandbox allow-scripts;.*connect-src 'none'/);
  assert.equal((await get(`${base}/dist/deep/`)).body, "<p>hi</p>\n");
  assert.equal((await get(`${base}/dist/app.js`)).body, "needle();\n");
  assert.equal((await get(`${base}/src/a.ts`)).status, 200);
  for (const p of ["local/note.txt", "src/debug.log", ".env", "dist/.ENV", "dist/etc/hosts", "dist/node_modules/y.js", "dist%2F..%2Flocal%2Fnote.txt", "dist/none.js"]) {
    assert.equal((await get(`${base}/${p}`)).status, 404, p);
  }
  // 鍵が違う・HTML でない・外していないファイル
  assert.equal((await get("site-ignored/xxx/dist/deep/index.html")).status, 404);
  assert.equal((await get("site-ignored/xxx/src/a.ts")).status, 404);
  assert.equal((await get("ignored-site?path=dist%2Fapp.js")).status, 404);
  assert.equal((await get("ignored-site?path=src%2Fa.ts")).status, 404);
});

test("アプリの枠の中で開いた HTML にだけ、選んだ文字を知らせるスクリプトを足す", async () => {
  const k = (await api("GET", `/api/projects/${id}/ignored-site?path=dist%2Fdeep%2Findex.html`)).body.key;
  const get = (p: string, dest: string) => call(env.app.handler, "GET", `/api/projects/${id}/site-ignored/${k}/${p}`, undefined, { "sec-fetch-dest": dest });
  const html = await get("dist/deep/index.html", "iframe");
  assert.ok(html.body.startsWith("<p>hi</p>\n"));
  assert.match(html.body, /icvPick/);
  assert.equal(html.headers?.["content-length"], String(Buffer.byteLength(html.body)));
  assert.equal((await get("dist/deep/index.html", "document")).body, "<p>hi</p>\n");
  assert.equal((await get("dist/app.js", "iframe")).body, "needle();\n");
});

test("鍵で読める範囲: 丸ごと外したフォルダ。無ければそのファイルだけ", () => {
  const list = ["src/a.ts", "web/b.ts"];
  assert.equal(ignoredScope("dist/x/i.html", list), "dist/");
  assert.equal(ignoredScope("web/dist/x/i.html", list), "web/dist/");
  assert.equal(ignoredScope("src/i.html", list), "src/i.html");
  assert.equal(ignoredScope("i.html", list), "i.html");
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
