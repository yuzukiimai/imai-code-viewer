import assert from "node:assert/strict";
import { test } from "node:test";
import { findLines } from "../../src/web/lib/html-lines.ts";

const HTML = `<!doctype html>
<html><head><title>同じ文</title>
<style>p { color: red }</style></head>
<body>
<!-- 同じ文 -->
<h1 title="a > b">見出し &amp; 題</h1>
<p>同じ文</p>
<p>長い文が
  <b>途中</b>で
  折り返す</p>
<ul><li>同じ文</li></ul>
<script>const x = "描いた文";</script>
</body></html>`;

test("選んだ文の行を探す（空白・改行・タグ・大文字小文字の違いは無いものとする）", () => {
  assert.deepEqual(findLines(HTML, "見出し & 題", ""), { start: 6, end: 6 });
  assert.deepEqual(findLines(HTML, "長い文が 途中で 折り返す", ""), { start: 8, end: 10 });
  assert.deepEqual(findLines("<p>Hello\nWorld</p>", "HELLO WORLD", ""), { start: 1, end: 2 });
});

test("同じ文がいくつもあれば、前の文字が合うもの。コメント・題は見ない", () => {
  assert.deepEqual(findLines(HTML, "同じ文", "見出し & 題\n"), { start: 7, end: 7 });
  assert.deepEqual(findLines(HTML, "同じ文", "同じ文 長い文が途中で折り返す"), { start: 11, end: 11 });
});

test("スクリプトの中の文・無い文・空の文は null", () => {
  assert.equal(findLines(HTML, "描いた文", ""), null);
  assert.equal(findLines(HTML, "無い", ""), null);
  assert.equal(findLines(HTML, "  ", ""), null);
});
