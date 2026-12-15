// コードの変換（TypeScript → JavaScript・やさしい書き方）と、ルールの md のテスト。偽の claude を使う。
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { convertedName, convertKindsFor, parseConvertKey, convertKey } from "../../src/shared/convert.ts";
import { parseConvertAnswer } from "../../src/server/learn/convert-service.ts";
import { call, makeApp, makeFolder, waitFor } from "./helpers.ts";

describe("変換の決まり（共通の関数）", () => {
  test("できる変換と、変換したあとの名前", () => {
    assert.deepEqual(convertKindsFor("src/a.ts"), ["js", "easy"]);
    assert.deepEqual(convertKindsFor("src/a.jsx"), ["easy"]);
    assert.deepEqual(convertKindsFor("src/a.d.ts"), []);
    assert.deepEqual(convertKindsFor("README.md"), []);
    assert.equal(convertedName("src/a.ts", "js"), "src/a.js");
    assert.equal(convertedName("src/A.tsx", "js"), "src/A.jsx");
    assert.equal(convertedName("x.mts", "js"), "x.mjs");
    assert.equal(convertedName("src/a.ts", "easy"), "src/a.ts");
    assert.deepEqual(parseConvertKey(convertKey("easy", "src/a b.ts")), { kind: "easy", path: "src/a b.ts" });
    assert.equal(parseConvertKey("overview"), null);
  });

  test("答えの読み取り: 印・``` で囲んだもの・印が無いもの", () => {
    assert.deepEqual(parseConvertAnswer("前置き\n<<<コード\nconst a = 1;\nコード>>>\n<<<変えたところ\n- 型を消した\n変えたところ>>>"), {
      code: "const a = 1;",
      notes: "- 型を消した",
    });
    assert.equal(parseConvertAnswer("<<<コード\n```js\nconst a = 1;\n```\nコード>>>").code, "const a = 1;");
    assert.equal(parseConvertAnswer("こうです\n```js\nconst b = 2;\n```").code, "const b = 2;");
    assert.throws(() => parseConvertAnswer("できませんでした"));
  });
});

describe("コードの変換の API", () => {
  let env: ReturnType<typeof makeApp>;
  let folder: string;
  let id: string;
  const api = (m: string, p: string, b?: unknown) => call(env.app.handler, m, p, b);

  before(async () => {
    folder = makeFolder({ "src/a.ts": "export function add(x: number, y: number) {\n  return x + y;\n}\n", "README.md": "# t\n" });
    env = makeApp();
    id = (await api("POST", "/api/projects", { path: folder })).body.project.id;
  });
  after(() => {
    env.close();
    rmSync(folder, { recursive: true, force: true });
  });

  test("ルール: 初めて読むと、はじめの中身を保存データの場所に写す。直す・戻す", async () => {
    const r = await api("GET", "/api/convert-rules/js");
    assert.equal(r.status, 200);
    assert.equal(r.body.isDefault, true);
    assert.equal(r.body.file, join(env.dataHome, "rules", "to-js.md"));
    assert.ok(existsSync(r.body.file));
    assert.equal((await api("POST", "/api/convert-rules/js", { text: " " })).status, 400);
    const saved = await api("POST", "/api/convert-rules/js", { text: "# 自分のルール\n- 型を消す\n" });
    assert.equal(saved.body.isDefault, false);
    assert.equal(readFileSync(r.body.file, "utf8"), "# 自分のルール\n- 型を消す\n");
    assert.equal((await api("DELETE", "/api/convert-rules/js")).body.isDefault, true);
    assert.equal((await api("GET", "/api/convert-rules/nai")).status, 400);
  });

  test("変換: ルールを渡して作る。ルールや元のファイルが変わったら知らせる", async () => {
    const base = `/api/projects/${id}/convert?kind=js&path=src/a.ts`;
    assert.equal((await api("GET", base)).body.result, null);
    // JS にできるのは TS のファイルだけ
    assert.equal((await api("POST", `/api/projects/${id}/convert`, { kind: "js", path: "README.md" })).status, 400);
    assert.equal((await api("POST", `/api/projects/${id}/convert`, { kind: "js", path: "src/nai.ts" })).status, 404);

    await api("POST", "/api/convert-rules/js", { text: "# 自分のルール\n" });
    const r = await api("POST", `/api/projects/${id}/convert`, { kind: "js", path: "src/a.ts" });
    assert.equal(r.status, 200);
    assert.equal(r.body.result.status, "pending");
    const st = await waitFor(async () => {
      const s = (await api("GET", base)).body;
      return s.result.status === "done" && s;
    });
    assert.equal(st.result.code, "export function add(x, y) {\n  return x + y;\n}\n");
    // 書き直したルールの md が、Claude に渡っている
    assert.match(st.result.notes, /# 自分のルール/);
    assert.equal(st.rulesChanged, false);
    assert.equal(st.sourceChanged, false);

    await api("POST", "/api/convert-rules/js", { text: "# 別のルール\n" });
    assert.equal((await api("GET", base)).body.rulesChanged, true);
    writeFileSync(join(folder, "src/a.ts"), "export const b = 2;\n");
    assert.equal((await api("GET", base)).body.sourceChanged, true);
    // やさしい書き方は別に持つ
    assert.equal((await api("GET", `/api/projects/${id}/convert?kind=easy&path=src/a.ts`)).body.result, null);
  });
});
