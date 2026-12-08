// 画面側の、DOM を使わない関数のテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRoute, routeUrl } from "../../src/web/app/route.ts";
import { buildTree } from "../../src/web/features/files/tree.ts";
import { highlight, langOf } from "../../src/web/lib/highlight.ts";
import { resolveLink } from "../../src/web/lib/markdown/links.ts";
import { parseMarkdown } from "../../src/web/lib/markdown/parse.ts";
import { markdownToHtml } from "../../src/web/lib/markdown/render.ts";

test("URL を読み、書き戻せる", () => {
  const r = parseRoute({ pathname: "/p/foo-1234", search: "?file=src/a.ts&L=3-5" });
  assert.deepEqual(r, { page: "project", id: "foo-1234", file: "src/a.ts", lines: { start: 3, end: 5 }, map: null });
  assert.equal(routeUrl(r), "/p/foo-1234?file=src/a.ts&L=3-5");
  // 地図を開いているときは、ファイルは書かない
  const m = parseRoute({ pathname: "/p/foo-1234", search: "?map=screen:/users" });
  assert.equal(m.page === "project" && m.map, "screen:/users");
  assert.equal(routeUrl({ page: "project", id: "foo-1234", file: "a.ts", lines: null, map: "all" }), "/p/foo-1234?map=all");
  assert.deepEqual(parseRoute({ pathname: "/", search: "" }), { page: "picker" });
});

const files = new Set(["src/a.ts", "docs/guide.md", "docs/img/x.png", "README.md"]);
const ctx = (dir = "") => ({ dir, isFile: (p: string) => files.has(p), imageUrl: (p: string) => `/raw?path=${p}` });

test("Markdown: HTML はエスケープし、ファイルのパスはリンクにする", () => {
  const html = markdownToHtml("<script>x</script> `src/a.ts:3` と `foo()`", ctx());
  assert.ok(!html.includes("<script>"));
  assert.match(html, /data-path="src\/a.ts" data-line="3"/);
  assert.match(html, /<code>foo\(\)<\/code>/);
  assert.match(markdownToHtml("```\n<b>\n```", ctx()), /<pre class="code-block"><code><span class="cl" data-l="2">&lt;b&gt;<\/span><\/code><\/pre>/);
});

test("Markdown: ブロックに元の行の番号が付く", () => {
  const src = ["# 見出し", "", "段落の", "続き", "", "- a", "  - 入れ子", "- [x] 済み", "", "| A | B |", "|---|:-:|", "| 1 | 2 |", "", "```ts", "const a = 1;", "```", "> 引用"].join("\n");
  const b = parseMarkdown(src);
  assert.deepEqual(b.map((x) => [x.type, x.start, x.end]), [
    ["heading", 1, 1], ["para", 3, 4], ["list", 6, 8], ["table", 10, 12], ["code", 14, 16], ["quote", 17, 17],
  ]);
  const list = b[2]!;
  assert.ok(list.type === "list");
  assert.equal(list.items.length, 2);
  assert.equal(list.items[1]!.checked, true);
  assert.equal(list.items[0]!.children[1]!.type, "list"); // 入れ子
  const table = b[3]!;
  assert.ok(table.type === "table");
  assert.deepEqual(table.align, ["", "center"]);
});

test("Markdown: リンクの行き先", () => {
  assert.deepEqual(resolveLink("./guide.md#L3-L5", ctx("docs")), { kind: "file", path: "docs/guide.md", line: 3, end: 5 });
  assert.deepEqual(resolveLink("../README.md", ctx("docs")), { kind: "file", path: "README.md" });
  assert.deepEqual(resolveLink("#使い方", ctx()), { kind: "anchor", slug: "使い方" });
  assert.equal(resolveLink("javascript:alert(1)", ctx()).kind, "none");
  assert.equal(resolveLink("https://example.com", ctx()).kind, "external");
  const html = markdownToHtml("![図](img/x.png) [外](https://example.com) [無い](nope.md)", ctx("docs"));
  assert.match(html, /<img src="\/raw\?path=docs\/img\/x.png"/);
  assert.match(html, /target="_blank" rel="noopener noreferrer"/);
  assert.match(html, /class="dead-link"/);
  assert.match(markdownToHtml("```mermaid\ngraph TD; A-->B\n```", ctx()), /class="mermaid-block" data-src="graph TD; A--&gt;B"/);
});

test("色付け: 行ごとに分け、複数行のコメントも行ごとに閉じる", () => {
  const lines = highlight("const a = 1; /* x\ny */\n", "a.ts");
  assert.equal(lines.length, 3);
  assert.match(lines[0]!, /<span class="hl-k">const<\/span>/);
  assert.match(lines[1]!, /<span class="hl-c">y \*\/<\/span>/);
  assert.equal(langOf("Dockerfile"), "docker");
  assert.deepEqual(highlight("<b>", "x.unknown"), ["&lt;b&gt;"]);
});

test("ツリー: フォルダを先に、名前の順に並べる", () => {
  const t = buildTree(["b.ts", "src/z.ts", "a.ts", "src/lib/x.ts"]);
  assert.deepEqual(t.map((n) => n.name), ["src", "a.ts", "b.ts"]);
  assert.deepEqual(t[0]!.children!.map((n) => n.name), ["lib", "z.ts"]);
});

test("ツリー: 読む順を渡すと、フォルダを入口から奥の順に並べる（ファイルは名前の順のまま）", () => {
  const t = buildTree(["db/t.ts", "routes/r.ts", "services/s.ts", "z.ts", "a.ts"], ["routes/r.ts", "services/s.ts", "db/t.ts", "z.ts"]);
  assert.deepEqual(t.map((n) => n.name), ["routes", "services", "db", "a.ts", "z.ts"]);
});

test("アイコン: 名前 → 長い拡張子 → 拡張子 → 言語 → ふつうのファイルの順に選ぶ", async () => {
  const { iconFile } = await import("../../src/web/features/files/icons.ts");
  const { readFileSync } = await import("node:fs");
  const m = JSON.parse(readFileSync(new URL("../../src/web/public/icons/icon-map.json", import.meta.url), "utf8"));
  assert.equal(iconFile(m, "a/package.json", "file"), m.fileNames["package.json"]);
  assert.equal(iconFile(m, "x.test.ts", "file"), m.fileExtensions["test.ts"]);
  assert.notEqual(iconFile(m, "x.test.ts", "file"), iconFile(m, "x.ts", "file"));
  assert.equal(iconFile(m, "Dockerfile.dev", "file"), m.languageIds["dockerfile"]); // 名前にも拡張子にも無く、言語で選ぶ
  assert.equal(iconFile(m, "no-such.zzz", "file"), m.file);
  assert.equal(iconFile(m, "src", "folder", true), m.folderNamesExpanded["src"]);
  assert.equal(iconFile(m, "zzz-unknown", "folder"), m.folder);
});

test("行に付くもの: 範囲の最後の行ごとに、質問とメモをまとめる", async () => {
  const { groupByPlace } = await import("../../src/web/features/annotations/group.ts");
  const t = (id: string, path: string, startLine?: number, endLine?: number) =>
    ({ id, path, startLine, endLine, messages: [], status: "done", createdAt: "" }) as never;
  const n = (id: string, path: string, startLine: number, endLine: number) => ({ id, path, startLine, endLine, text: "", createdAt: "" });
  const { byPlace, whole } = groupByPlace("a.ts", [t("t1", "a.ts", 2, 3), t("t2", "a.ts"), t("t3", "b.ts", 1, 1)], [n("n1", "a.ts", 3, 3)], (e) => e);
  assert.deepEqual(whole.map((x) => x.id), ["t2"]);
  assert.deepEqual(byPlace.get(3)?.threads.map((x) => x.id), ["t1"]);
  assert.deepEqual(byPlace.get(3)?.notes.map((x) => x.id), ["n1"]);
  assert.equal(byPlace.size, 1);
});

test("あいまい検索: ファイル名で当たるものを上にする", async () => {
  const { fuzzySearch, fuzzyMatch } = await import("../../src/web/lib/fuzzy.ts");
  const hits = fuzzySearch("cv", ["src/web/features/viewer/CodeView.tsx", "src/convert/very-long-name.ts", "README.md"]);
  assert.equal(hits[0]!.path, "src/web/features/viewer/CodeView.tsx");
  assert.ok(!hits.some((h) => h.path === "README.md"));
  assert.equal(fuzzyMatch("xyz", "abc"), null);
});

test("HTML に mark を差し込む: タグと文字参照をまたいでも壊さない", async () => {
  const { markInHtml } = await import("../../src/web/lib/mark.ts");
  // 元の文字: a<b c（&lt; は 1 文字）
  const html = `<span class="k">a&lt;b</span> c`;
  assert.equal(markInHtml(html, [{ start: 1, end: 3 }]), `<span class="k">a<mark class="find-hit">&lt;b</mark></span> c`);
  assert.equal(
    markInHtml(html, [{ start: 2, end: 5, current: true }]),
    `<span class="k">a&lt;<mark class="find-hit current">b</mark></span><mark class="find-hit current"> c</mark>`,
  );
  assert.equal(markInHtml("abc", []), "abc");
});

test("ファイル内検索: 行と位置を返す。単語全体・大文字小文字の区別", async () => {
  const { findInText } = await import("../../src/shared/search-matcher.ts");
  assert.deepEqual(findInText("foo bar\nFoo food", { q: "foo" }), [
    { line: 1, start: 0, end: 3 },
    { line: 2, start: 0, end: 3 },
    { line: 2, start: 4, end: 7 },
  ]);
  assert.equal(findInText("Foo food", { q: "foo", caseSensitive: true }).length, 1);
  assert.equal(findInText("foo food", { q: "foo", wholeWord: true }).length, 1);
  assert.equal(findInText("a\nb", { q: "^", regex: true }).length, 0);
});

test("日本語訳の区切り: 全部の行を、訳のまとまりごとに切れ目なく分ける", async () => {
  const { groupLines } = await import("../../src/web/features/learn/ja-groups.ts");
  assert.deepEqual(groupLines(6, [{ start: 4, end: 9, ja: "b" }, { start: 2, end: 2, ja: "a" }]), [
    { start: 1, end: 1 },
    { start: 2, end: 2, ja: "a" },
    { start: 3, end: 3 },
    { start: 4, end: 6, ja: "b" },
  ]);
  assert.deepEqual(groupLines(2, []), [{ start: 1, end: 2 }]);
});

test("HTML に好きなタグを差し込む: カッコの色分けの span", async () => {
  const { markInHtml } = await import("../../src/web/lib/mark.ts");
  const h = '<span class="hl-f">f</span>(a)';
  const out = markInHtml(h, [
    { start: 1, end: 2, tag: { name: "span", attrs: 'class="br d0" data-pair="1"' } },
    { start: 3, end: 4, tag: { name: "span", attrs: 'class="br d0" data-pair="1"' } },
  ]);
  assert.equal(out, '<span class="hl-f">f</span><span class="br d0" data-pair="1">(</span>a<span class="br d0" data-pair="1">)</span>');
});

test("用語集の用語を、行の中で探す（長い言い方が先・英字は単語の区切り・日本語は文字の一致）", async () => {
  const { glossaryMatcher } = await import("../../src/web/lib/glossary-match.ts");
  const g = (id: string, term: string, aliases: string[] = []) => ({ id, term, aliases, desc: id, source: "manual" as const });
  const m = glossaryMatcher([g("base", "base"), g("baseId", "base id", ["baseId"]), g("kyoten", "拠点"), g("x", "x")]);
  const line = "const baseId = base + 拠点の数; // database";
  assert.equal(m(line, line.indexOf("baseId") + 2)?.id, "baseId");
  assert.equal(m(line, line.indexOf("base +"))?.id, "base");
  assert.equal(m(line, line.indexOf("拠点") + 1)?.id, "kyoten");
  assert.equal(m(line, line.indexOf("database") + 5), null, "単語の途中は当てない");
  assert.equal(m("x = 1", 0), null, "1 文字の言い方は使わない");
  assert.equal(m("BASE", 1)?.id, "base", "英字は大文字小文字を問わない");
});

test("Markdown: フォルダへのリンク・コードブロックの言語・同じ見出しの id を分ける", () => {
  const c = { ...ctx("docs"), isDir: (p: string) => p === "src" || p === "src/web" };
  assert.deepEqual(resolveLink("../src/", c), { kind: "dir", path: "src" });
  assert.deepEqual(resolveLink("/src/web", c), { kind: "dir", path: "src/web" });
  assert.equal(resolveLink("../nothing/", c).kind, "none");
  assert.match(markdownToHtml("`src/web/` を見る", c), /<a href="#" class="dir-link" data-dir="src\/web"/);
  assert.match(markdownToHtml("```ts\nconst a = 1;\n```", ctx()), /<div class="code-lang">ts<\/div><pre class="code-block has-lang">/);
  const html = markdownToHtml("## 使い方\n\n## 使い方\n\n## 使い方", ctx());
  assert.deepEqual([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]), ["使い方", "使い方-1", "使い方-2"]);
});

test("⌘P: 空白で区切った言葉は順不同で当てる", async () => {
  const { fuzzyMatch } = await import("../../src/web/lib/fuzzy.ts");
  assert.ok(fuzzyMatch("handler glossary", "api/routes/glossary/handler.ts"));
  assert.ok(fuzzyMatch("glossary handler", "api/routes/glossary/handler.ts"));
  assert.equal(fuzzyMatch("handler nothing", "api/routes/glossary/handler.ts"), null);
});

test("Markdown: リストの項目と表の行に、元の行（data-l）を付ける。項目・行だけに質問できるように", () => {
  const html = markdownToHtml("- a\n  続き\n- b\n\n| x | y |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |", ctx());
  assert.match(html, /<li data-l="1-2">/);
  assert.match(html, /<li data-l="3-3">/);
  assert.match(html, /<tr data-l="5">/);
  assert.match(html, /<tr data-l="7">.*<tr data-l="8">/);
  // コードブロックは 1 行ずつ（フェンスの次の行から）
  assert.match(markdownToHtml("```ts\nconst a = 1;\n\nb();\n```", ctx()), /data-l="2">.*data-l="3"><\/span>.*data-l="4">/);
});
