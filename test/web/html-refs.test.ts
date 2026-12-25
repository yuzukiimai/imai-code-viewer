// HTML が読んでいるファイルを拾う（web/lib/html-refs.ts）のテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlRefs } from "../../src/web/lib/html-refs.ts";

test("CSS・画像・スクリプトを、フォルダの中のパスで拾う。リンクと外のものは数えない", () => {
  const html = `<link rel="stylesheet" href="../css/a.css?v=1"><img alt="x" src='img/%E5%9B%B3.png'><script src=/top.js></script>
    <a href="other.html">x</a><a class="b" href="b.html">y</a><img src="https://example.com/z.png"><img src="data:image/png;base64,AA==">
    <style>@import "t.css"; .a{background:url("bg.svg#x")}</style><a href="#top">z</a>`;
  assert.deepEqual([...htmlRefs(html, "docs/日本/r.html")].sort(), ["docs/css/a.css", "docs/日本/bg.svg", "docs/日本/img/図.png", "docs/日本/t.css", "top.js"].sort());
});
