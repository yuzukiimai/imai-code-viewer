# TypeScript を JavaScript にするときの決まり

<!--
このファイルは「変換 ▾ → JavaScript にする」を押すたびに読み直します。書き換えると、次の変換から効きます。
見出しや箇条書きは、自由に足したり消したりしてかまいません。
このファイルは git で管理しています。前の中身に戻したいときは git で戻します。
-->

## 消すもの

- 型の注釈（`name: string`、`(): number` など）
- `interface` と `type` の宣言
- 型だけの import・export（`import type { A } from "./a"`、`import { type A, b }` の `type A`）
- `as X`・`satisfies X`・名前の後ろの `!`（「null ではない」と言い切る書き方）
- ジェネリクス（`<T>`、`useState<string>()` の `<string>`）
- `implements X`、`declare`、`abstract`
- `public`・`private`・`protected`・`readonly`・`override`（`#` で始まる名前にはしない。消すだけ）
- 省略できる印の `?`（`name?: string` の `?`）

## 書き換えるもの

- `enum` は、同じ名前と値を持つオブジェクトにする（`const Color = Object.freeze({ Red: 0, Green: 1 });`）
- コンストラクタ引数のプロパティ（`constructor(private name: string)`）は、ふつうの引数にして、`this.name = name;` を書く
- `namespace` は、同じ名前のオブジェクトにする
- 消した型のうち、読むのに役立つもの（関数の引数と返り値、変数の中身が何か）は、JSDoc のコメントで残す
  - 例: `/** @param {string} name 名前 @returns {number} */`
  - 型が長すぎるとき（中身の多いオブジェクトなど）は、`{object}` のように短くしてよい

## 変えないもの

- 書き方（`??`・`?.`・アロー関数・分割代入など）は、元のまま。やさしく書き直さない
- 名前、コメント、行の並び、空行、import のパス
- JSX（`<div>…</div>`）は JSX のまま
