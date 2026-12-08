// 全体の地図のページの文字の処理のテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirsFromDoc, liveSlice } from "../../src/shared/map-guide.ts";

test("例のコード: find の行から、カッコの組の終わりまで。字下げはそろえる。見つからなければ null", () => {
  const lines = ["const a = 1;", "  export class X {", "    run() {", "      return 1;", "    }", "  }", "after"];
  assert.deepEqual(liveSlice({ path: "x.ts", find: "export class X", block: "{" }, lines), { text: "export class X {\n  run() {\n    return 1;\n  }\n}", start: 2, end: 6 });
  assert.deepEqual(liveSlice({ path: "x.ts", find: "const a", lines: 2 }, lines), { text: "const a = 1;\n  export class X {", start: 1, end: 2 });
  assert.equal(liveSlice({ path: "x.ts", find: "無い" }, lines), null);
  // 長いものは途中を省く
  const long = ["f() {", ...Array.from({ length: 40 }, (_, i) => `  x${i};`), "}"];
  const r = liveSlice({ path: "x.ts", find: "f()", block: "{" }, long)!;
  assert.ok(r.text.includes("行を省略"));
  assert.equal(r.end, 42);
});

test("フォルダの役割: 1 列目がパスの表だけを読む", () => {
  const md = ["# 説明", "", "| 名前 | 意味 |", "| --- | --- |", "| 犬 | 動物 |", "| 猫 | 動物 |", "", "| パス | 役割 | 技術 |", "|---|---|---|", "| `app/api/` | サーバー | Hono |", "| **app/web** | 画面 | React |", "| 説明だけ | x | y |"].join("\n");
  const r = dirsFromDoc(md);
  assert.deepEqual(r.head, ["役割", "技術"]);
  assert.deepEqual(r.rows, [
    { path: "app/api/", cells: ["サーバー", "Hono"] },
    { path: "app/web", cells: ["画面", "React"] },
  ]);
});
