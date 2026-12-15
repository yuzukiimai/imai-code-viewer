// コードの変換（TypeScript → JavaScript・やさしい書き方）と、ルールの md のテスト。
// JavaScript にするのは AI を使わないので本物で、やさしい書き方は偽の claude で確かめる。
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { convertedName, convertKindsFor, parseConvertKey, convertKey } from "../../src/shared/convert.ts";
import { parseConvertAnswer } from "../../src/server/learn/convert-service.ts";
import { tidyStripped, tsToJs } from "../../src/server/learn/ts-to-js.ts";
import { call, makeApp, makeFolder, waitFor } from "./helpers.ts";

describe("変換の決まり（共通の関数）", () => {
  test("できる変換と、変換したあとの名前", () => {
    assert.deepEqual(convertKindsFor("src/a.ts"), ["js", "easy", "both"]);
    assert.deepEqual(convertKindsFor("src/a.jsx"), ["easy"]);
    assert.deepEqual(convertKindsFor("src/a.d.ts"), []);
    assert.deepEqual(convertKindsFor("README.md"), []);
    assert.equal(convertedName("src/a.ts", "js"), "src/a.js");
    assert.equal(convertedName("src/A.tsx", "js"), "src/A.jsx");
    assert.equal(convertedName("x.mts", "js"), "x.mjs");
    assert.equal(convertedName("src/a.ts", "easy"), "src/a.ts");
    assert.equal(convertedName("src/a.ts", "both"), "src/a.js");
    assert.deepEqual(parseConvertKey(convertKey("both", "src/a.ts")), { kind: "both", path: "src/a.ts" });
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

describe("TypeScript → JavaScript（AI なし）", () => {
  test("Node で型を消し、跡の空白と型だけの行を片付ける。空いている行・コメント・字下げは残す", async () => {
    const src = [
      'import type { A } from "./a";',
      'import { type B, c } from "./c";',
      "",
      "interface User {",
      "  name?: string;",
      "}",
      "",
      "// 名前を返す",
      "export function label<T>(user: User | null, n = 1 as number): string {",
      "  let v: Array<string> = [];",
      "",
      "  return user!.name satisfies string;",
      "}",
      "export abstract class K implements I {",
      "  private a?: number;",
      "  g(this: K, x?: number): void {}",
      "}",
      "",
    ].join("\n");
    const r = await tsToJs("src/a.ts", src);
    assert.equal(r.via, "node");
    assert.equal(
      r.code,
      [
        'import { c } from "./c";',
        "",
        "// 名前を返す",
        "export function label(user, n = 1) {",
        "  let v = [];",
        "",
        "  return user.name;",
        "}",
        "export class K {",
        "  a;",
        "  g(x) {}",
        "}",
        "",
      ].join("\n"),
    );
  });

  test("Node が扱えない書き方（enum）と .tsx は tsc で。書き方の誤りは断る", async () => {
    const e = await tsToJs("src/a.ts", "enum C { A }\nconst x: number = 1;\n");
    assert.equal(e.via, "tsc");
    assert.match(e.code, /^var C;/);
    assert.match(e.code, /const x = 1;/);
    const t = await tsToJs("src/A.tsx", 'import { b } from "./b";\nconst a = <div>{b as any}</div>;\n');
    assert.equal(t.code, 'import { b } from "./b";\nconst a = <div>{b}</div>;\n');
    await assert.rejects(tsToJs("src/a.tsx", "const = = ;"), /変換できませんでした: a\.tsx\(1,7\)/);
  });

  test("長さの違う行（日本語の型を消したときなど）も壊さない", () => {
    assert.equal(tidyStripped("let a = 1;\n", "let a = 1;\n"), "let a = 1;\n");
    assert.equal(tidyStripped("type T = 1;\n\n\nlet a = 1;", "           \n\n\nlet a = 1;"), "let a = 1;\n");
  });
});

describe("コードの変換の API", () => {
  let env: ReturnType<typeof makeApp>;
  let folder: string;
  let id: string;
  const api = (m: string, p: string, b?: unknown) => call(env.app.handler, m, p, b);

  before(async () => {
    folder = makeFolder({
      "src/a.ts": "export function add(x: number, y: number) {\n  return x + y;\n}\n",
      "src/c.ts": "export function twice(n: number): number {\n  return n * 2;\n}\n",
      "README.md": "# t\n",
    });
    env = makeApp();
    id = (await api("POST", "/api/projects", { path: folder })).body.project.id;
  });
  after(() => {
    env.close();
    rmSync(folder, { recursive: true, force: true });
  });

  test("ルール: 設定の rulesDir の md を読む・直す。JavaScript にするのにルールは無い", async () => {
    const r = await api("GET", "/api/convert-rules/easy");
    assert.equal(r.status, 200);
    assert.equal(r.body.file, join(env.dataHome, "rules", "easy.md"));
    assert.match(r.body.text, /^# やさしい書き方にするときの決まり/);
    assert.equal((await api("POST", "/api/convert-rules/easy", { text: " " })).status, 400);
    await api("POST", "/api/convert-rules/easy", { text: "# 自分のルール\n- if で書く\n" });
    assert.equal(readFileSync(r.body.file, "utf8"), "# 自分のルール\n- if で書く\n");
    assert.equal((await api("GET", "/api/convert-rules/js")).status, 400);
    assert.equal((await api("GET", "/api/convert-rules/nai")).status, 400);
  });

  test("JavaScript にする: AI を使わず、読むたびに今のファイルから作る", async () => {
    const logSize = () => (existsSync(env.log) ? readFileSync(env.log, "utf8").length : 0);
    const before = logSize();
    const st = (await api("GET", `/api/projects/${id}/convert?kind=js&path=src/a.ts`)).body;
    assert.equal(st.result.status, "done");
    assert.equal(st.result.code, "export function add(x, y) {\n  return x + y;\n}\n");
    assert.equal(logSize(), before, "claude を呼んでいない");
    assert.equal((await api("POST", `/api/projects/${id}/convert`, { kind: "js", path: "src/a.ts" })).status, 400);
    assert.equal((await api("GET", `/api/projects/${id}/convert?kind=js&path=README.md`)).status, 400);
    assert.equal((await api("GET", `/api/projects/${id}/convert?kind=js&path=src/nai.ts`)).status, 404);
  });

  test("やさしい書き方: ルールを渡して Claude に作らせる。ルールや元のファイルが変わったら知らせる", async () => {
    const base = `/api/projects/${id}/convert?kind=easy&path=src/a.ts`;
    assert.equal((await api("GET", base)).body.result, null);
    assert.equal((await api("POST", `/api/projects/${id}/convert`, { kind: "easy", path: "README.md" })).status, 400);

    await api("POST", "/api/convert-rules/easy", { text: "# 自分のルール\n" });
    const r = await api("POST", `/api/projects/${id}/convert`, { kind: "easy", path: "src/a.ts" });
    assert.equal(r.status, 200);
    assert.equal(r.body.result.status, "pending");
    const st = await waitFor(async () => {
      const s = (await api("GET", base)).body;
      return s.result.status === "done" && s;
    });
    // 偽の claude は型の注釈を消して返す
    assert.equal(st.result.code, "export function add(x, y) {\n  return x + y;\n}\n");
    // 書き直したルールの md が、Claude に渡っている
    assert.match(st.result.notes, /# 自分のルール/);
    assert.equal(st.rulesChanged, false);
    assert.equal(st.sourceChanged, false);

    await api("POST", "/api/convert-rules/easy", { text: "# 別のルール\n" });
    assert.equal((await api("GET", base)).body.rulesChanged, true);
    writeFileSync(join(folder, "src/a.ts"), "export const b = 2;\n");
    assert.equal((await api("GET", base)).body.sourceChanged, true);
  });

  test("JS＋やさしく: AI なしで JavaScript にしてから、それを Claude に渡す", async () => {
    const base = `/api/projects/${id}/convert?kind=both&path=src/c.ts`;
    assert.equal((await api("GET", base)).body.result, null);
    assert.equal((await api("POST", `/api/projects/${id}/convert`, { kind: "both", path: "README.md" })).status, 400);
    const r = await api("POST", `/api/projects/${id}/convert`, { kind: "both", path: "src/c.ts" });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const st = await waitFor(async () => {
      const s = (await api("GET", base)).body;
      return s.result.status === "done" && s;
    });
    assert.equal(st.result.code, "export function twice(n) {\n  return n * 2;\n}\n");
    // Claude に渡したコードは、もう型を消したもの
    const sent = readFileSync(env.log, "utf8").trim().split("\n").map((l) => JSON.parse(l).prompt as string).at(-1)!;
    assert.match(sent, /<<<コード\nexport function twice\(n\) \{/);
    assert.match(sent, /書き直したあとの名前: src\/c\.js/);
  });
});
