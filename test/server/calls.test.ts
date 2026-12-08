// 呼び出し階層の API のテスト。偽の言語サーバー（test/fixtures/fake-lsp.mjs）を profile.json で使う。
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { call, makeApp, makeFolder } from "./helpers.ts";

const FAKE_LSP = fileURLToPath(new URL("../fixtures/fake-lsp.mjs", import.meta.url));

let env: ReturnType<typeof makeApp>;
let folder: string;
let id: string;
const api = (m: string, p: string, b?: unknown) => call(env.app.handler, m, p, b);

before(async () => {
  env = makeApp();
  folder = makeFolder({
    "a.fk": "function main\nfunction helper\n\n\n  helper()\n  helper()\n",
    "b.fk": "\n\nhelper()\n",
    "c.txt": "text\n",
  });
  const r = await api("POST", "/api/projects", { path: folder });
  id = r.body.project.id;
  writeFileSync(
    join(env.dataHome, "projects", id, "profile.json"),
    JSON.stringify({ languageServers: [{ name: "Fake", extensions: [".fk"], command: process.execPath, args: [FAKE_LSP] }] }),
  );
});
after(() => {
  env.close();
  rmSync(folder, { recursive: true, force: true });
});

test("呼び出し元: 呼んでいる関数と行。ファイルの直下からの呼び出しは、ファイルの名前で出す", async () => {
  const r = await api("GET", `/api/projects/${id}/nav/calls?path=a.fk&line=2&col=12&dir=in`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.root.name, "helper");
  assert.deepEqual(
    r.body.items.map((x: any) => [x.name, x.kind, x.path, x.line, x.sites.map((s: any) => `${s.path}:${s.line}`)]),
    [
      ["main", "関数", "a.fk", 1, ["a.fk:5", "a.fk:6"]],
      ["b.fk（ファイルの直下）", "ファイル", "b.fk", 1, ["b.fk:3"]],
    ],
  );
});

test("呼び出し先: 同じ行で 2 回呼んでも、行は 1 つにまとめる", async () => {
  const r = await api("GET", `/api/projects/${id}/nav/calls?path=a.fk&line=1&col=11&dir=out`);
  assert.equal(r.body.root.name, "main");
  assert.deepEqual(r.body.items.map((x: any) => [x.name, x.sites.map((s: any) => s.line)]), [["helper", [5, 6]]]);
});

test("関数でない所・言語サーバーの無いファイルでは、わけを返す", async () => {
  const none = await api("GET", `/api/projects/${id}/nav/calls?path=a.fk&line=3&col=1&dir=in`);
  assert.equal(none.body.root, null);
  assert.match(none.body.error, /関数・メソッドの名前の上/);
  const txt = await api("GET", `/api/projects/${id}/nav/calls?path=c.txt&line=1&col=1&dir=in`);
  assert.equal(txt.body.root, null);
  assert.match(txt.body.error, /言語サーバーが無い/);
});
