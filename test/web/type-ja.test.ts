// 型を日本語に言い換えるテストと、ホバーの読み取り。
import assert from "node:assert/strict";
import { test } from "node:test";
import { explainHover, parseParams, typeJa } from "../../src/web/lib/type-ja.ts";

test("型を日本語に言い換える", () => {
  assert.equal(typeJa("string"), "文字列");
  assert.equal(typeJa("Promise<string[]>"), "あとで「「文字列」の配列」が届く入れ物（Promise。await で中身を取り出す）");
  assert.equal(typeJa("Promise<void>"), "終わるのを待てる入れ物（Promise。結果の値は無い。await で終わるまで待つ）");
  assert.equal(typeJa("string | undefined"), "文字列、または 無い（undefined / null）");
  assert.equal(typeJa('"in" | "out"'), '次の値のどれか: "in"・"out"');
  assert.equal(typeJa('Pick<FileSource, "list" | "read">'), "FileSource のうち、list・read だけを持つ型");
  assert.equal(typeJa("Map<string, { a: number }>"), "文字列 から オブジェクト（いくつかのプロパティをまとめたもの） を引ける Map（辞書）");
  assert.equal(typeJa("(d: string, n: number) => void"), "関数（d・n を受け取り、何も返さない を返す）");
  assert.equal(typeJa("(() => string) | null"), "関数（何も受け取らず、文字列 を返す）、または 無い（undefined / null）");
  assert.equal(typeJa("[string, number]"), "2 つ組（文字列、数）");
  assert.equal(typeJa("RelatedDocs"), "RelatedDocs 型");
  assert.equal(typeJa("T"), "T（型の引数。使う側が < > で決める型）");
});

test("引数の並びを読む（省略できる・いくつでも・分割代入）", () => {
  assert.deepEqual(parseParams('a: string, b?: Map<string, number>, ...rest: (1 | 2)[], { x, y }: P'), [
    { name: "a", type: "string", optional: false, rest: false },
    { name: "b", type: "Map<string, number>", optional: true, rest: false },
    { name: "rest", type: "(1 | 2)[]", optional: false, rest: true },
    { name: "{ x, y }", type: "P", optional: false, rest: false },
  ]);
});

const h = (code: string) => explainHover("```typescript\n" + code + "\n```\n説明");

test("ホバーから、何か・引数・戻り値・型を取り出す", () => {
  assert.deepEqual(h('function relatedDocs(path: string, files: Pick<FileSource, "list" | "read">): RelatedDocs'), {
    kind: "関数",
    name: "relatedDocs",
    params: [
      { name: "path", type: "string", optional: false, rest: false },
      { name: "files", type: 'Pick<FileSource, "list" | "read">', optional: false, rest: false },
    ],
    returns: "RelatedDocs",
  });
  assert.deepEqual(h("const add: (d: string, score: number) => void"), {
    kind: "関数",
    name: "add",
    params: [
      { name: "d", type: "string", optional: false, rest: false },
      { name: "score", type: "number", optional: false, rest: false },
    ],
    returns: "void",
  });
  assert.deepEqual(h("(property) list: () => string[]"), { kind: "プロパティ", name: "list", params: [], returns: "string[]" });
  assert.deepEqual(h("const all: string[]"), { kind: "定数", name: "all", type: "string[]" });
  assert.deepEqual(h("(parameter) path: string"), { kind: "引数", name: "path", type: "string" });
  assert.deepEqual(h("(method) Array<string>.map<U>(callbackfn: (value: string) => U): U[]"), {
    kind: "メソッド",
    name: "map",
    params: [{ name: "callbackfn", type: "(value: string) => U", optional: false, rest: false }],
    returns: "U[]",
  });
  assert.equal(h("(alias) function useState<S>(initial: S): [S, Dispatch<S>] (+1 overload)")?.overloads, 2);
  assert.deepEqual(h("type CallDir = \"in\" | \"out\""), { kind: "型", name: "CallDir", type: '"in" | "out"' });
  assert.equal(h("interface Props"), null);
  assert.equal(explainHover("説明だけ"), null);
});
