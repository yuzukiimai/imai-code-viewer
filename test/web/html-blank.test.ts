import assert from "node:assert/strict";
import { test } from "node:test";
import { blankReason } from "../../src/web/lib/html-blank.ts";

const page = (script: string, body = '<div id="app"></div>') =>
  `<!doctype html><html><head><title>題</title><style>a{}</style></head><body><!-- 注 -->${body}<noscript>JS を有効に</noscript>${script}</body></html>`;

test("中身が空で、スクリプトを読めない HTML は、理由を返す", () => {
  const vite = '<html><head><title>x</title><script type="module" crossorigin src="/assets/index-a.js"></script></head><body><div id="app"></div></body></html>';
  assert.equal(blankReason(vite)?.src, "/assets/index-a.js");
  assert.match(blankReason(vite)!.why, /「\/」で始まる/);
  assert.match(blankReason(page('<script type="module" src="/main.tsx"></script>'))!.why, /ビルドする前/);
  assert.match(blankReason(page("<script src=https://cdn.example.com/a.js></script>"))!.why, /外のサイト/);
  assert.match(blankReason(page('<script type="module" src="./a.js"></script>'))!.why, /module/);
});

test("見えるものがある・読めるスクリプトがある・スクリプトが無いときは、何も言わない", () => {
  assert.equal(blankReason(page('<script src="/a.js"></script>', "<h1>表</h1>")), null);
  assert.equal(blankReason(page('<script src="/a.js"></script>', '<img src="a.png">')), null);
  assert.equal(blankReason(page('<script src="/a.js"></script><script src="b.js"></script>')), null);
  assert.equal(blankReason(page("<script>draw()</script>")), null);
  assert.equal(blankReason(page("")), null);
});
