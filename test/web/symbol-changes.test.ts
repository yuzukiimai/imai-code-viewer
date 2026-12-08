// 「何が変わったか」の一言のテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { collectDeclarations } from "../../src/shared/syntax/declarations.ts";
import { symbolChanges } from "../../src/shared/syntax/symbol-changes.ts";

const texts = (before: string | null, after: string, path = "x.ts") => symbolChanges(path, before, after).map((c) => c.text);

test("宣言の種類と名前を集める", () => {
  const d = collectDeclarations(
    `import a, { b as c, type D } from "./m.ts";
import * as ns from "n";
import "side-effect";
export async function run(x: number): Promise<void> {
  return;
}
export const add = (a: number, b: number) => a + b;
const ERRORS = { NOT_FOUND: 404, save(x) { return x; } } as const;
export class Repo extends Base {
  private readonly db: Db;
  constructor(db: Db) { super(); this.db = db; }
  get size() { return 1; }
  @Log() async find(id: string) { return null; }
}
interface Props {
  name: string
  onClick(): void
}
type Mode = "a" | "b";
enum Color { Red, Green }
export default function () {}
`,
    "x.ts",
  );
  assert.deepEqual(
    [...d.decls].map(([n, x]) => `${x.kind} ${n}`),
    ["関数 run", "関数 add", "定数 ERRORS", "クラス Repo", "インターフェース Props", "型 Mode", "列挙 Color", "関数 default"],
  );
  assert.deepEqual([...d.imports], [["a", "./m.ts"], ["c", "./m.ts"], ["D", "./m.ts"], ["ns", "n"]]);
  assert.deepEqual([...d.decls.get("Repo")!.members!].map(([n, m]) => `${m.kind} ${n}`), ["プロパティ db", "コンストラクター constructor", "ゲッター・セッター size", "メソッド find"]);
  assert.deepEqual([...d.decls.get("ERRORS")!.members!].map(([n, m]) => `${m.kind} ${n}`), ["キー NOT_FOUND", "メソッド save"]);
  assert.deepEqual([...d.decls.get("Props")!.members!].map(([n, m]) => `${m.kind} ${n}`), ["プロパティ name", "メソッド onClick"]);
  assert.deepEqual([...d.decls.get("Color")!.members!.keys()], ["Red", "Green"]);
});

test("追加・削除・中身の変更・引数の変更を言い分ける", () => {
  const before = `function a() { return 1; }\nfunction b(x) { return x; }\nconst gone = 1;\n`;
  const after = `function a() { return 2; }\nfunction b(x, y) { return x; }\nexport function c() {}\n`;
  assert.deepEqual(texts(before, after), ["関数 a の中身を変更", "関数 b の引数・戻り値を変更", "関数 c を追加", "定数 gone を削除"]);
});

test("メンバーの単位で書く。コメントと空白だけの違いは変更にしない", () => {
  const before = `const ERRORS = {\n  BAD: 400,\n  GONE: 410,\n};\nclass A {\n  run() { return 1; }\n}\n`;
  const after = `const ERRORS = {\n  BAD:   400, // 悪い\n  NOT_FOUND: 404,\n};\nclass A {\n  run() { return 2; }\n}\n`;
  assert.deepEqual(texts(before, after), ["定数 ERRORS にキー NOT_FOUND を追加", "定数 ERRORS からキー GONE を削除", "クラス A のメソッド run を変更"]);
});

test("import の増減を、どこからかとまとめて書く", () => {
  assert.deepEqual(texts(`import { a } from "./m";\n`, `import { a, b, c } from "./m";\nimport x from "y";\n`), [
    "import に b・c を追加（./m から）",
    "import に x を追加（y から）",
  ]);
});

test("新しいファイルは、全部を追加にする。位置も返す", () => {
  const after = `\nexport const x = 1;\n`;
  const r = symbolChanges("x.ts", null, after);
  assert.deepEqual(r, [{ change: "add", text: "定数 x を追加", at: after.indexOf("x =") }]);
});

test("; を書かない書き方と、改行のある union 型", () => {
  const before = `type T = {\n  a: string\n  mode:\n    | "x"\n    | "y"\n}\nconst v = 1\nconst w = 2\n`;
  const after = `type T = {\n  a: string\n  mode:\n    | "x"\n    | "z"\n}\nconst v = 1\nconst w = 3\n`;
  assert.deepEqual(texts(before, after), ["型 T のプロパティ mode を変更", "定数 w を変更"]);
});

test("関数の中の宣言は拾わない（テンプレート文字列の ${ } があっても）", () => {
  const src = "export function f() {\n  const s = `a${b}c`;\n  const t = 1;\n  return s + t;\n}\nconst g = 1;\n";
  assert.deepEqual([...collectDeclarations(src, "x.ts").decls.keys()], ["f", "g"]);
});
