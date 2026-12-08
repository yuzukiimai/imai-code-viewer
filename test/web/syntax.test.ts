// 文法の解説とカッコの組のテスト。コードの中の「n 番目の needle の先頭（+ shift）」が、どの書き方と見分けられるか。
import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeCode } from "../../src/shared/syntax/code-syntax.ts";
import { SYNTAX } from "../../src/web/lib/syntax/dictionary.ts";

function at(code: string, needle: string, nth = 0, shift = 0): number {
  let i = -1;
  for (let n = 0; n <= nth; n++) i = code.indexOf(needle, i + 1);
  assert.ok(i >= 0, `${needle} が無い`);
  return i + shift;
}
const keyOf = (code: string, needle: string, nth = 0, shift = 0, path = "a.ts") => analyzeCode(code, path)!.explainAt(at(code, needle, nth, shift))?.key;

const CASES: [string, string, number, string | undefined, string?][] = [
  // [コード, 探す文字, 何番目か, 期待するキー, ファイル名]
  ["const a = b?.c ?? d;", "?.", 0, "optchain"],
  ["const a = b?.c ?? d;", "??", 0, "nullish"],
  ["const a = b?.c ?? d;", "const", 0, "constKw"],
  ["const a = b?.c ?? d;", "=", 0, "assign"],
  ["const f = (x: number) => x * 2;", ":", 0, "typeAnnot"],
  ["const f = (x: number) => x * 2;", "number", 0, "basicType"],
  ["const f = (x: number) => x * 2;", "=>", 0, "arrow"],
  ["const f = (x: number) => x * 2;", "*", 0, "arith"],
  ["const o = { a: 1, b };", ":", 0, "objColon"],
  ["const o = { a: 1, b };", "b", 0, "shorthand"],
  ["const { a, b: c } = o;", "{", 0, "objDestr"],
  ["const { a, b: c } = o;", ":", 0, "objDestr"],
  ["const [x, y] = list;", "[", 0, "arrDestr"],
  ["const v = list[0];", "[", 0, "elementAccess"],
  ["const v = ok ? 1 : 2;", "?", 0, "ternary"],
  ["const v = ok ? 1 : 2;", ":", 0, "ternary"],
  ["type T = { a?: string };", "?", 0, "optional"],
  ["type T = { a?: string };", "type", 0, "typeAlias"],
  ["type T = A | B;", "|", 0, "union"],
  ["const n = a | b;", "|", 0, undefined],
  ["type C<T> = T extends string ? 1 : 2;", "?", 0, "condType"],
  ["type C<T> = T extends string ? 1 : 2;", "extends", 0, "condType"],
  ["type C<T> = T extends string ? 1 : 2;", "<", 0, "generics"],
  ["function f<T>(a: T[]): T { return a[0]!; }", "[", 0, "arrayType"],
  ["function f<T>(a: T[]): T { return a[0]!; }", "!", 0, "nonNull"],
  ["function f<T>(a: T[]): T { return a[0]!; }", "return", 0, "return"],
  ["if (!ok) return;", "!", 0, "not"],
  ["if (a < b) { x(); }", "<", 0, "compare"],
  ["const m = new Map<string, number>();", "<", 0, "generics"],
  ["const m = new Map<string, number>();", "new", 0, "new"],
  ["const x = y as const;", "as", 0, "asConst"],
  ["const x = y as Foo;", "as", 0, "asExpr"],
  ['import { a as b } from "m";', "as", 0, "importAs"],
  ['import { a as b } from "m";', "from", 0, "fromKw"],
  ['import { a as b } from "m";', '"', 0, "stringLit"],
  ["function g(...args: string[]) {}", "...", 0, "rest"],
  ["f(...args);", "...", 0, "spread"],
  ["function h(a = 1) {}", "=", 0, "defaultParam"],
  ["const s = `a ${b} c`;", "${", 0, "template"],
  ["const s = `a ${b} c`;", "`", 0, "template"],
  ["// メモ\nconst a = 1;", "//", 0, "comment"],
  ["// メモ\nconst a = 1;", "メモ", 0, undefined],
  ["switch (x) { case 1: break; default: y(); }", "break", 0, "switchCase"],
  ["switch (x) { case 1: break; default: y(); }", ":", 0, "switchCase"],
  ["for (const a of list) { if (a) continue; }", "of", 0, "forOf"],
  ["const r = /a(b)c/g.test(s);", "(", 0, "regex"],
  ["const q = a / b / c;", "/", 1, "arith"],
  ["class A { private x!: number; get y() { return 1; } }", "!", 0, "definite"],
  ["class A { private x!: number; get y() { return 1; } }", "private", 0, "access"],
  ["class A { private x!: number; get y() { return 1; } }", "get", 0, "accessor"],
  ["const el = <div className={a}>{b}</div>;", "div", 0, "jsxElement", "a.tsx"],
  ["const el = <div className={a}>{b}</div>;", "{", 1, "jsxExpr", "a.tsx"],
  ["const el = <><p/></>;", "<", 0, "jsxFragment", "a.tsx"],
  ["const x = obj.type;", "type", 0, undefined],
  ["const o = { type: 1 };", "type", 0, undefined],
];

test("記号・キーワードが、どの書き方かを見分ける", () => {
  for (const [code, needle, nth, want, path] of CASES) {
    assert.equal(keyOf(code, needle, nth, 0, path), want, `${code} の ${nth + 1} 番目の ${needle}`);
  }
});

test("見分けたキーは、どれも辞書にある", () => {
  for (const [, , , want] of CASES) if (want) assert.ok(SYNTAX[want], want);
});

test("カッコの組と役目", () => {
  const code = 'if (ok) {\n  send(a, "x)", [1, 2]);\n}';
  const s = analyzeCode(code, "a.ts")!;
  const call = s.explainAt(at(code, "("))!.pair!;
  assert.equal(code[call.close], ")");
  assert.match(call.role!, /^if の条件/);
  const send = s.explainAt(at(code, "(", 1))!.pair!;
  assert.equal(send.close, code.lastIndexOf(")"));
  assert.match(send.role!, /関数 send を呼ぶ.*3 つ/);
  assert.match(s.explainAt(at(code, "{"))!.pair!.role!, /条件が成り立ったとき/);
  assert.match(s.explainAt(at(code, "["))!.pair!.role!, /配列を作る.*2 つ/);
  assert.deepEqual(s.pairs.map((p) => p.depth), [0, 0, 1, 2]);
});

test("アロー関数の引数と、メソッドの定義", () => {
  const code = "const f = async (a, b) => a;\nclass K { run(x) { return x; } }";
  const s = analyzeCode(code, "a.ts")!;
  assert.match(s.explainAt(at(code, "("))!.pair!.role!, /受け取る値（引数）.*2 つ/);
  assert.match(s.explainAt(at(code, "(", 1))!.pair!.role!, /受け取る値（引数）.*1 つ/);
  assert.match(s.explainAt(at(code, "{", 1))!.pair!.role!, /関数の中身/);
});

test("ほかの言語は、文字列とコメントを飛ばしてカッコを数える", () => {
  const code = "def f(a):  # (\n    return g('(', [a])\n";
  const s = analyzeCode(code, "x.py")!;
  assert.equal(s.pairs.length, 3);
  assert.equal(s.explainAt(at(code, "("))!.pair!.close, at(code, ")"));
  assert.equal(s.explainAt(at(code, "("))!.key, undefined);
  assert.equal(analyzeCode("# 見出し (a)", "a.md"), null);
});

test("JSX のタグの組（自分で閉じるタグは組にしない。カッコの深さには混ぜない）", () => {
  const src = `const v = (\n  <div class="a">\n    <Foo.Bar x={<br />} />\n    <>\n      <span>{n}</span>\n    </>\n  </div>\n);\n`;
  const s = analyzeCode(src, "x.tsx")!;
  const tags = s.pairs.filter((p) => p.tag).map((p) => [src.slice(p.open, p.open + p.openLen), src.slice(p.close, p.close + p.closeLen)]);
  assert.deepEqual(tags, [
    ["<span", "</span>"],
    ["<>", "</>"],
    ["<div", "</div>"],
  ]);
  const div = s.pairs.find((p) => p.tag && src.startsWith("<div", p.open))!;
  assert.equal(s.explainAt(src.indexOf("</div>") + 3)?.pair, div);
  assert.match(div.role!, /<div>/);
  // ( ) の深さは 0 のまま（タグで深くならない）
  assert.equal(s.pairs.find((p) => !p.tag && src[p.open] === "(")?.depth, 0);
  assert.equal(analyzeCode(src.replace(/\n/g, " "), "x.ts")?.pairs.some((p) => p.tag) ?? false, false, ".ts では JSX を読まない");
});

test("HTML: タグの組と、中身を持たないタグの < と >。コメントと script の中は数えない", () => {
  const code = '<div class="a">\n  <br>\n  <!-- <p> -->\n  <script>if (a < b) x = "<i>";</script>\n  <img src="x" />\n</div>';
  const s = analyzeCode(code, "index.html")!;
  const div = s.explainAt(code.indexOf("<div"))?.pair;
  assert.equal(div?.tag, true);
  assert.equal(code.slice(div!.close, div!.close + div!.closeLen), "</div>");
  assert.equal(div?.openLen, 4);
  const br = s.explainAt(code.indexOf("<br"))?.pair;
  assert.equal(code[br!.close], ">");
  const img = s.explainAt(code.indexOf("<img"))?.pair;
  assert.equal(code.slice(img!.close, img!.close + 2), "/>");
  // 組は div・br・script・img の 4 つ（コメントの <p>、script の中の <i> は数えない）
  assert.equal(s.pairs.length, 4);
});
