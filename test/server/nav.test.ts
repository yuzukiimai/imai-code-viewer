// コードの移動のテスト。TS は本物の言語サーバー（このアプリの TypeScript 7）を使う。
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import { wordAt } from "../../src/server/lsp/text-nav.ts";
import { call, makeApp, makeFolder } from "./helpers.ts";

test("行の中の名前を取り出す", () => {
  assert.equal(wordAt("const helloWorld = 1;", 8), "helloWorld");
  assert.equal(wordAt("f(abc)", 6), "abc"); // 名前のすぐ後ろでも取る
  assert.equal(wordAt("a + b", 3), "");
});

describe("コードの移動", () => {
  let env: ReturnType<typeof makeApp>;
  let folder: string;
  let id: string;
  const api = (p: string) => call(env.app.handler, "GET", `/api/projects/${id}${p}`);

  before(async () => {
    folder = makeFolder({
      "tsconfig.json": JSON.stringify({ compilerOptions: { strict: true, module: "nodenext" } }),
      "src/lib.ts": "/** あいさつを返す */\nexport function greet(name: string): string {\n  return `hi ${name}`;\n}\n",
      "src/main.ts": 'import { greet } from "./lib.js";\nconsole.log(greet("a"));\nconsole.log(greet("b"));\n',
      "tool/run.py": "def helper(x):\n    return x\n\nprint(helper(1))\n",
    });
    env = makeApp();
    id = (await call(env.app.handler, "POST", "/api/projects", { path: folder })).body.project.id;
  });
  after(() => {
    env.close();
    rmSync(folder, { recursive: true, force: true });
  });

  test("TS: 定義へ移動", { timeout: 60_000 }, async () => {
    const r = await api("/nav/definition?path=src/main.ts&line=2&col=14");
    assert.equal(r.status, 200);
    assert.equal(r.body.by, "lsp");
    assert.equal(r.body.word, "greet");
    assert.deepEqual(
      r.body.locations.map((l: { path: string; line: number; inProject: boolean }) => [l.path, l.line, l.inProject]),
      [["src/lib.ts", 2, true]],
    );
  });

  test("TS: 参照とホバー", { timeout: 60_000 }, async () => {
    const refs = await api("/nav/references?path=src/lib.ts&line=2&col=17");
    const places = refs.body.locations.map((l: { path: string; line: number }) => `${l.path}:${l.line}`).sort();
    assert.deepEqual(places, ["src/lib.ts:2", "src/main.ts:1", "src/main.ts:2", "src/main.ts:3"]);
    const h = await api("/nav/hover?path=src/main.ts&line=2&col=14");
    assert.match(h.body.text, /greet\(name: string\): string/);
    assert.match(h.body.text, /あいさつを返す/);
  });

  test("TS の外の言語は、文字の検索で代わりに探す", async () => {
    const r = await api("/nav/definition?path=tool/run.py&line=4&col=8");
    assert.equal(r.body.by, "text");
    assert.deepEqual(r.body.locations.map((l: { path: string; line: number }) => [l.path, l.line]), [["tool/run.py", 1]]);
    const refs = await api("/nav/references?path=tool/run.py&line=1&col=6");
    assert.equal(refs.body.locations.length, 2);
  });

  test("名前で探す: TS は言語サーバー、ほかは文字の検索", { timeout: 60_000 }, async () => {
    const r = await api("/nav/symbols?q=gre");
    assert.ok(r.body.by.includes("lsp"));
    assert.ok(r.body.symbols.some((s: { name: string; path: string }) => s.name === "greet" && s.path === "src/lib.ts"));
    const py = await api("/nav/symbols?q=help");
    assert.deepEqual(py.body.symbols.map((s: { name: string; kind: string }) => [s.name, s.kind]), [["helper", "関数"]]);
  });

  test("行と桁が無ければ断る", async () => {
    assert.equal((await api("/nav/definition?path=src/main.ts")).status, 400);
  });
});
