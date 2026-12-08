// リポジトリの中での使われ方（組み込み・ライブラリの関数と、早見表の書き方）を集めるテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { apiJa, apisInText, collectUsage, pickExamples } from "../../src/server/code/usage.ts";

const shown = (t: string) => apisInText(t).map((x) => `${x.hit.origin}|${x.hit.owner ? `${x.hit.owner}.` : ""}${x.hit.name}`);

test("import した名前: 名前空間のメンバー・関数・new・タグを、ライブラリの名前で数える。import type・相対は数えない", () => {
  const t = [
    'import { z } from "zod";',
    'import { useState as useS } from "react";',
    'import * as fs from "node:fs";',
    'import { Hono } from "hono";',
    'import { Link } from "@tanstack/react-router";',
    'import type { Ctx } from "hono";',
    'import { helper } from "./helper";',
    "const s = z.object({ a: z.string() });",
    "const [v] = useS(0);",
    'fs.readFileSync("a");',
    "const app = new Hono();",
    'const el = <Link to="/">x</Link>;',
    "helper();",
  ].join("\n");
  const got = shown(t);
  for (const k of ["zod|object", "zod|string", "react|useState", "node|readFileSync", "hono|Hono", "@tanstack/react-router|Link"]) assert.ok(got.includes(k), k);
  assert.ok(!got.some((k) => k.includes("helper") || k.includes("Ctx")));
  // 書かれた形（別名）を見せる
  assert.equal(apisInText(t).find((x) => x.hit.name === "useState")!.hit.display, "useS");
});

test("組み込み: Owner.name・関数・new と、名前で持ち主が 1 つに決まるメソッド（推定）。get などの紛らわしい名前は数えない", () => {
  const t = ["const a = JSON.parse(s);", "await Promise.all(xs);", "setTimeout(f, 1);", "const m = new Map();", "xs.map((x) => x).filter(Boolean);", "m.get(1);", 's.startsWith("a");'].join("\n");
  const r = apisInText(t);
  const got = r.map((x) => `${x.hit.origin}|${x.hit.owner ? `${x.hit.owner}.` : ""}${x.hit.name}`);
  for (const k of ["js|JSON.parse", "js|Promise.all", "js|setTimeout", "js|Map", "js|Array.map", "js|Array.filter", "js|String.startsWith"]) assert.ok(got.includes(k), k);
  assert.ok(!got.some((k) => k.endsWith(".get")));
  assert.equal(r.find((x) => x.hit.name === "map")!.hit.guess, true);
  assert.equal(r.find((x) => x.hit.name === "parse")!.hit.guess, undefined);
});

test("ライブラリのオブジェクトのメソッドは、そのライブラリを import しているファイルでだけ数える", () => {
  const withDrizzle = 'import { eq } from "drizzle-orm";\ndb.select().from(t).where(eq(t.id, 1));';
  assert.ok(shown(withDrizzle).some((k) => k.startsWith("drizzle-orm|") && k.endsWith(".where")));
  assert.ok(!shown("q.where(1);").some((k) => k.endsWith(".where")));
});

test("説明は 持ち主.名前 → ライブラリ:名前 → 名前 の順に辞書を引く", () => {
  assert.ok(apiJa({ owner: "Array", name: "map", origin: "js" }).length > 0);
  assert.ok(apiJa({ owner: "", name: "setTimeout", origin: "js" }).length > 0);
  assert.equal(apiJa({ owner: "", name: "noSuchThing", origin: "x" }), "");
});

test("代表例は、テスト・自動生成を後回しにし、別々のファイルから選ぶ", () => {
  const ex = pickExamples(
    [
      { path: "src/a.test.ts", line: 1, text: "" },
      { path: "src/routeTree.gen.ts", line: 1, text: "" },
      { path: "src/b.ts", line: 3, text: "" },
      { path: "src/b.ts", line: 9, text: "" },
      { path: "src/c.ts", line: 1, text: "" },
    ],
    3,
  );
  assert.deepEqual(
    ex.map((e) => `${e.path}:${e.line}`),
    ["src/b.ts:3", "src/c.ts:1", "src/a.test.ts:1"],
  );
});

test("リポジトリ全体: 書き方と関数を数え、出どころごとにまとめる。node_modules と .d.ts は見ない", () => {
  const files: Record<string, string> = {
    "src/a.ts": 'import { z } from "zod";\nconst x = a?.b ?? 1;\nconst s = z.object({});\nJSON.parse("1");\n',
    "src/b.tsx": "export const f = async () => { await JSON.parse(\"2\"); };\n",
    "node_modules/z/index.js": "JSON.parse(1);",
    "src/types.d.ts": "declare const q: number;",
    "README.md": "JSON.parse(1)",
  };
  const r = collectUsage(Object.keys(files), (p) => files[p] ?? null);
  const parse = r.apis.find((a) => a.key === "js|JSON.parse")!;
  assert.equal(parse.count, 2);
  assert.equal(parse.display, "JSON.parse");
  assert.ok(parse.ja.length > 0);
  assert.deepEqual(r.origins.map((o) => o.origin), ["js", "zod"]);
  assert.ok(Object.keys(r.syntax).length > 0);
  const anyKey = Object.values(r.syntax)[0]!;
  assert.ok(anyKey.total >= 1 && anyKey.examples[0]!.path.startsWith("src/"));
});
