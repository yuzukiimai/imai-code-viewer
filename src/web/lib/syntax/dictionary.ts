// 文法の解説の辞書（JavaScript・TypeScript・React と、基本の記号・キーワード）。
// 項目を足すときは、ここと shared/syntax/resolve.ts の見分け方を直す。
// 各項目の欄
//   title   見出し
//   desc    どういうものか（仕組み）
//   why     いつ・なぜ使うか
//   equiv   この書き方を使わずに書くと、どうなるか（同じ意味のコード）
//   example 例（コメント付き）
//   note    注意（つまずきやすい点）
//   lang    どの言語の文法か。JS は TypeScript でもそのまま使う。TS は TypeScript だけ（型のため）。React は JSX
//   group   main: 記号やキーワードの書き方、basic: 基本の記号とキーワード

export type SyntaxEntry = {
  title: string;
  desc: string;
  why?: string;
  equiv?: string;
  example?: string;
  note?: string;
  lang: "JS" | "TS" | "React" | "JS・TS";
  group: "main" | "basic";
};

// 早見表に出す順に並べる
export const SYNTAX: Record<string, SyntaxEntry> = {
  "constKw": {
    "group": "main",
    "lang": "JS",
    "title": "const / let（変数の宣言）",
    "desc": "値に名前を付けて、あとで使えるようにする書き方。名前を付けた入れ物を「変数」と呼ぶ。const で作った変数には、あとから別の値を入れ直せない。let で作った変数は入れ直せる。",
    "why": "ほとんどの変数は一度決めたら変えないので、まず const を使う。数を数えるなど、途中で値が変わるときだけ let を使う。const なら「この値は途中で変わらない」と読む人に伝わる。",
    "example": "const max = 10;   // max はずっと 10\nlet count = 0;    // count はあとで変えられる\ncount = count + 1; // OK: count は 1 になる\nmax = 20;         // エラー: const は入れ直せない",
    "note": "const でも、中身の配列（値を順に並べたもの）やオブジェクト（名前と値の組をまとめたもの）は変更できる。const list = []; list.push(1); は OK。入れ直せないのは変数そのものだけ。= は「右の値を左の変数に入れる」という意味で、「等しい」ではない。等しいかを調べるのは ===。var という古い書き方もあるが、今は使わない。"
  },
  "typeAnnot": {
    "group": "main",
    "lang": "TS",
    "title": ": 型（型注釈）",
    "desc": "変数・引数・戻り値が「どんな種類の値か」を、名前の後ろに : 型 の形で書く。この値の種類を「型」と呼ぶ（number は数、string は文字列）。引数は関数が受け取る値、戻り値は関数が返す値。TypeScript だけの書き方で、動かすときには消えて普通の JavaScript になる。",
    "why": "違う種類の値を入れると、動かす前にエディタがエラーで教えてくれる。また、関数に何を渡して何が返るかが、型を見るだけで分かる。",
    "equiv": "// JavaScript では型を書かない\nlet count = 0;\nfunction toText(n) {\n  return String(n);\n}",
    "example": "let count: number = 0;        // count は数\nconst name: string = \"太郎\";  // name は文字列\n\n// 数を受け取り、文字列を返す関数\nfunction toText(n: number): string {\n  return String(n);\n}\n\ncount = \"a\"; // エラー: 数の変数に文字列は入れられない",
    "note": "型がはっきりしているとき（const x = 1 など）は、書かなくても TypeScript が自動で型を決める。これを「型推論」と呼ぶ。そのため、型注釈が無い変数も多い。: はほかの場所でも使う。{ name: \"太郎\" } の : は「名前: 値」の区切り、a ? b : c の : は「そうでなければ」の意味で、型注釈とは別もの。"
  },
  "arrow": {
    "group": "main",
    "lang": "JS",
    "title": "=> アロー関数",
    "desc": "関数（処理をまとめたもの）を短く書く書き方。(引数) => 戻り値 の形で書く。=> の左が受け取る値（引数）、右が返す値（戻り値）。右側を { } で囲むと、中に複数の文を書ける。そのときは return で返す値を書く。",
    "why": "関数をほかの関数に渡す場面でよく使う。たとえば map（配列の要素を 1 つずつ変換する）に渡す処理や、ボタンを押したときの処理など。function と書くより短い。",
    "equiv": "// function で書くと同じ意味\nconst double = function (x: number) {\n  return x * 2;\n};",
    "example": "const double = (x: number) => x * 2;  // x を受け取り、x * 2 を返す\ndouble(3); // 6\n\n// 各要素の id だけを集めた配列を作る\nlist.map((item) => item.id);\n\nconst greet = (name: string) => {\n  const msg = `こんにちは ${name}`;\n  return msg;  // { } で囲んだら return が要る\n};",
    "note": "=>（イコールと大なり）は、>=（以上）とは別もの。引数が 1 つなら x => x * 2 と ( ) を省ける（整形の道具の設定で、いつも付けることも多い）。オブジェクトを返すときは () => ({ id: 1 }) のように ( ) で囲む。{ } だけだと、関数の中身の始まりと見なされる。"
  },
  "objDestr": {
    "group": "main",
    "lang": "JS",
    "title": "{ } 分割代入（オブジェクト）",
    "desc": "オブジェクト（名前と値の組をまとめたもの）から値を取り出して、同じ名前の変数に入れる書き方。オブジェクトの中のそれぞれの値を「プロパティ」と呼ぶ。= の左の { } の中に、取り出したいプロパティの名前を並べる。",
    "why": "user.name、user.age と何度も書かずに済む。関数の引数で使うと、その関数がどのプロパティを使うかが、引数を見るだけで分かる。React の部品（コンポーネント）が受け取る値（props）でよく使う。",
    "equiv": "const { name, age } = user;\n// ↑ は ↓ と同じ\nconst name = user.name;\nconst age = user.age;",
    "example": "const user: { name: string; age: number; role?: string } = { name: \"太郎\", age: 20 };\nconst { name, age } = user;      // name は \"太郎\"、age は 20\nconst { name: userName } = user; // 名前を変えて取り出す（userName は \"太郎\"）\nconst { role = \"一般\" } = user;   // role が無いので、初期値の \"一般\" になる\n\n// 引数のオブジェクトから title を取り出す\nfunction Card({ title }: { title: string }) {}",
    "note": "{ a: b } は「a を取り出して b という名前にする」という意味。型注釈の : とは別もの。{ } は使う場所で意味が変わる。= の左なら「取り出す」（この書き方）、= の右なら「オブジェクトを作る」、if や関数の後ろなら「処理のまとまり」。無いプロパティを取り出すと undefined（値が無いことを表す値）になる。"
  },
  "arrDestr": {
    "group": "main",
    "lang": "JS",
    "title": "[ ] 分割代入（配列）",
    "desc": "配列（値を順に並べたもの）の中身を、前から順に取り出して変数に入れる書き方。配列の中の 1 つ 1 つの値を「要素」と呼ぶ。= の左の [ ] の中に、変数の名前を順番に並べる。",
    "why": "React の useState は [今の値, 値を変える関数] の 2 つを配列で返すので、この書き方で受け取る。",
    "equiv": "const [count, setCount] = useState(0);\n// ↑ は ↓ と同じ\nconst state = useState(0);\nconst count = state[0];\nconst setCount = state[1];",
    "example": "const [first, second] = [\"a\", \"b\"]; // first は \"a\"、second は \"b\"\nconst [, second2] = [\"a\", \"b\"];     // 最初を飛ばして 2 番目だけ\n\nconst [count, setCount] = useState(0);\n// count: 今の値（最初は 0）\n// setCount: 値を変える関数。setCount(1) で count が 1 になり、画面が描き直される",
    "note": "オブジェクトの分割代入は名前で取り出し、配列の分割代入は順番で取り出す。だから変数の名前は自由に付けられる。[ ] は = の左なら「取り出す」、= の右なら「配列を作る」、list[0] のように名前の直後なら「要素を読む」。"
  },
  "shorthand": {
    "group": "main",
    "lang": "JS",
    "title": "{ name } プロパティの省略記法",
    "desc": "オブジェクトを作るとき、プロパティ（オブジェクトの中の値）の名前と変数の名前が同じなら、{ name: name } を { name } と短く書ける。",
    "why": "同じ名前を 2 回書かずに済む。いくつかの変数をまとめてオブジェクトにして渡すときによく使う。",
    "equiv": "const user = { name, age };\n// ↑ は ↓ と同じ\nconst user = { name: name, age: age };",
    "example": "const name = \"太郎\";\nconst age = 20;\nconst user = { name, age }; // { name: \"太郎\", age: 20 }",
    "note": "分割代入の const { name } = user と見た目は同じ。{ } が = の左にあれば「取り出す」、右にあれば「作る」。"
  },
  "spread": {
    "group": "main",
    "lang": "JS",
    "title": "... スプレッド構文（展開）",
    "desc": "配列やオブジェクトの前に ... を付けると、中身をばらして、その場に 1 つずつ書いたのと同じになる。",
    "why": "元を変えずにコピーを作るとき、2 つを合わせるとき、一部だけ変えた新しいオブジェクトを作るときに使う。React では状態（画面に出すために覚えておく値）を直接書き換えず、新しいオブジェクトを作って入れ替えるので、とてもよく使う。",
    "equiv": "const b = [...a, 4];\n// ↑ は、a が [1, 2, 3] なら ↓ と同じ\nconst b = [1, 2, 3, 4];\n\nconst next = { ...state, count: 1 };\n// ↑ は、state のプロパティを全部コピーして、count だけ 1 にしたもの",
    "example": "const a = [1, 2, 3];\nconst b = [...a, 4];     // [1, 2, 3, 4]（a はそのまま）\nconst c = [...a, ...b];  // 2 つの配列をつなぐ\n\nconst user = { name: \"太郎\", age: 20 };\nconst older = { ...user, age: 21 }; // { name: \"太郎\", age: 21 }\n\nMath.max(...a);  // Math.max(1, 2, 3) と同じ",
    "note": "コピーされるのは 1 段目だけ（浅いコピー）。中にあるオブジェクトは、元と同じものを指したまま。同じ名前のプロパティは、後ろに書いたほうが残る。同じ ... でも、関数の引数を受け取る側や、分割代入の = の左に書くと「残りをまとめる」という逆の意味になる。"
  },
  "rest": {
    "group": "main",
    "lang": "JS",
    "title": "... 残りをまとめる（残余引数）",
    "desc": "関数を作るとき、最後の引数（関数が受け取る値）の前に ... を付けると、そこから後ろに渡された値をすべて 1 つの配列にまとめて受け取る。",
    "why": "渡される値の数が決まっていない関数を作るときに使う。",
    "example": "function sum(...nums: number[]) {\n  return nums.reduce((a, b) => a + b, 0); // 全部を足す\n}\nsum(1, 2, 3); // nums は [1, 2, 3]、結果は 6\n\nfunction log(level: string, ...messages: string[]) {}\nlog(\"info\", \"a\", \"b\"); // level は \"info\"、messages は [\"a\", \"b\"]",
    "note": "見た目はスプレッド構文と同じ ...。関数を作る側（引数の並び）に書くと「まとめる」、関数を呼ぶ側（sum(...list)）に書くと「ばらす」。"
  },
  "restBind": {
    "group": "main",
    "lang": "JS",
    "title": "... 分割代入の残り",
    "desc": "分割代入（= の左の { } や [ ] で値を取り出す書き方）で、取り出さなかった残りを、まとめて 1 つのオブジェクト（配列）に入れる。",
    "why": "一部のプロパティだけを取り除いたコピーを作るときに使う。",
    "example": "const user = { id: 1, name: \"太郎\", age: 20 };\nconst { id, ...rest } = user;\n// id は 1\n// rest は { name: \"太郎\", age: 20 }（id を除いたもの）\n\nconst [first, ...others] = [1, 2, 3]; // first は 1、others は [2, 3]",
    "note": "同じ ... でも、= の右に書くと「ばらす」（スプレッド構文）。= の左なら「まとめる」。"
  },
  "optchain": {
    "group": "main",
    "lang": "JS",
    "title": "?. オプショナルチェーン",
    "desc": "a?.b は「a が null か undefined なら、エラーにせず undefined を返す。そうでなければ a.b を読む」という意味。null と undefined は、どちらも「値が無い」ことを表す特別な値。",
    "why": "値が無いかもしれないもの（まだ読み込んでいないデータ、省略できるプロパティなど）を読むときに使う。普通の . で null の中身を読もうとすると、エラーで処理が止まってしまう。",
    "equiv": "const name = user?.name;\n// ↑ は ↓ と同じ\nconst name = user === null || user === undefined ? undefined : user.name;",
    "example": "// user は、名前を持つオブジェクトか null のどちらか\nfunction show(user: { name: string } | null) {\n  user.name;   // エラー: user が null かもしれない\n  user?.name;  // user が null なら undefined（エラーにならない）\n}\n\nlist?.[0];        // 配列が無ければ undefined\nonClose?.();      // 関数があれば呼ぶ。無ければ何もしない\nuser?.address?.city; // つなげて書ける",
    "note": "似た記号に注意。?. は「無ければ読まない」。?? は「無ければこの値を使う」。a ? b : c の ? は条件で分ける三項演算子。age?: number の ? は「省略できる」。?? と組み合わせて user?.name ?? \"名無し\" のように、無いときの値を決めることが多い。"
  },
  "nullish": {
    "group": "main",
    "lang": "JS",
    "title": "?? null 合体演算子",
    "desc": "a ?? b は「a が null か undefined なら b、そうでなければ a」という意味。null と undefined は、どちらも「値が無い」ことを表す特別な値。",
    "why": "値が無いときに使う値（初期値）を決めるときに使う。|| （または）でも似たことができるが、|| は 0 や空の文字列 \"\" も置き換えてしまう。?? は 0 や \"\" をそのまま残すので、数や文字列の初期値には ?? が安全。",
    "equiv": "const size = input ?? 10;\n// ↑ は ↓ と同じ\nconst size = input === null || input === undefined ? 10 : input;",
    "example": "null ?? 10       // 10\nundefined ?? 10  // 10\n0 ?? 10          // 0（0 は値があると見なす）\n\"\" ?? \"なし\"     // \"\"\n\n0 || 10          // 10（|| だと 0 も置き換わってしまう）",
    "note": "?? と ?. は別もの。?. は「無ければ読まない」、?? は「無ければこの値を使う」。"
  },
  "nullishAssign": {
    "group": "main",
    "lang": "JS",
    "title": "??= null のときだけ代入",
    "desc": "a ??= b は「a が null か undefined のときだけ、a に b を入れる」という意味。null と undefined は「値が無い」ことを表す特別な値。",
    "why": "まだ値が無いときだけ、初期値を入れたいときに使う。",
    "equiv": "cache[key] ??= [];\n// ↑ は ↓ と同じ\nif (cache[key] === null || cache[key] === undefined) {\n  cache[key] = [];\n}",
    "example": "const cache: Record<string, number[]> = {};\n(cache[\"a\"] ??= []).push(1); // cache.a が無ければ [] を入れてから、1 を足す",
    "note": "?? は「値を選ぶ」だけで、変数は変わらない。??= は変数に値を入れる。"
  },
  "ternary": {
    "group": "main",
    "lang": "JS",
    "title": "条件 ? A : B 三項演算子",
    "desc": "条件が true なら A、false なら B になる式（値になるもの）。? の前が条件、? と : の間が true のときの値、: の後ろが false のときの値。",
    "why": "if 文は値にならないので、変数に入れられない。三項演算子は値になるので、変数に入れたり、JSX（React で画面を書く書き方）の中に書いたりできる。",
    "equiv": "const label = isError ? \"失敗\" : \"成功\";\n// ↑ は ↓ と同じ\nlet label;\nif (isError) {\n  label = \"失敗\";\n} else {\n  label = \"成功\";\n}",
    "example": "const label = isError ? \"失敗\" : \"成功\";\n\n// JSX の中で、表示を切り替える\n<p>{loading ? \"読み込み中…\" : data.title}</p>",
    "note": "a ? b : c ? d : e のように重ねると読みにくい。3 つ以上に分かれるときは if 文を使う。?. や ?? の ? とは別もの。: も、型注釈（x: number）の : とは別もの。"
  },
  "andand": {
    "group": "main",
    "lang": "JS",
    "title": "&& かつ",
    "desc": "a && b は、a と b の両方が true のときだけ true になる。正確には「a が false とみなせる値なら a を、そうでなければ b を返す」。false とみなせる値は false・0・\"\"（空の文字列）・null・undefined・NaN。",
    "why": "if の条件で「両方を満たす」を書くときに使う。React では「条件を満たすときだけ表示する」ためによく使う。",
    "equiv": "{isOpen && <Dialog />}\n// ↑ は、isOpen が true か false なら ↓ と同じ\n{isOpen ? <Dialog /> : false}  // false は画面に何も出ない",
    "example": "if (isLoggedIn && isAdmin) {} // 両方 true のときだけ\n\n// JSX の中で使う\n<div>{isOpen && <Dialog />}</div>     // isOpen が true のときだけ Dialog を表示\n<div>{error && <p>{error}</p>}</div>  // error があるときだけ表示",
    "note": "React で {count && <p>…</p>} と書くと、count が 0 のとき画面に 0 と出てしまう。{count > 0 && …} のように、true か false になる条件にする。& が 1 つの A & B は型を組み合わせる書き方（交差型）で、&& とは別もの。"
  },
  "oror": {
    "group": "main",
    "lang": "JS",
    "title": "|| または",
    "desc": "a || b は、a か b のどちらかが true なら true になる。正確には「a が true とみなせる値なら a を、そうでなければ b を返す」。",
    "why": "if の条件で「どちらかを満たす」を書くときに使う。値が無いときの初期値を決めるのにも使われる。",
    "example": "if (isAdmin || isOwner) {} // どちらかが true なら\n\nconst name = input || \"名無し\"; // input が空なら \"名無し\"",
    "note": "false とみなせる値は false・0・\"\"（空の文字列）・null・undefined・NaN。初期値に使うと 0 や \"\" も置き換わるので、それが困るときは ?? を使う。| が 1 つの A | B は「A か B のどちらかの型」（ユニオン型）で、|| とは別もの。"
  },
  "strictEq": {
    "group": "main",
    "lang": "JS",
    "title": "=== / !== 比べる（== / != も）",
    "desc": "a === b は、a と b の型（値の種類。数・文字列など）と値が両方同じなら true。a !== b はその逆で、違えば true。== と != は、型をそろえてから比べる古い書き方。",
    "why": "== は型を自動で変えてから比べるので、1 == \"1\" が true になるなど、思わぬ結果になる。そのため、ふつうは === と !== を使う。",
    "example": "1 === 1       // true\n1 === \"1\"     // false（数と文字列で型が違う）\n1 == \"1\"      // true（== は型をそろえてから比べる）\nnull === undefined // false\n\nif (status !== \"done\") {} // done でなければ",
    "note": "= が 1 つは「入れる」（代入）で、比べるのではない。比べるときは === を使う。オブジェクトや配列の === は「同じものか」を比べる。中身が同じでも、別々に作ったものは false になる（[1] === [1] は false）。"
  },
  "not": {
    "group": "main",
    "lang": "JS",
    "title": "! 否定",
    "desc": "値の前に ! を付けると、true と false が反対になる。!a は、a が true とみなせる値なら false、false とみなせる値（false・0・\"\"・null・undefined・NaN）なら true になる。",
    "why": "「〜でなければ」という条件を書くときに使う。!! と 2 つ重ねると、どんな値でも true か false に変えられる。",
    "example": "if (!isReady) return;   // 準備ができていなければ、ここで終わる\n!true    // false\n!0       // true（0 は false とみなす）\n!!\"abc\"  // true（文字があれば true）",
    "note": "! の位置で意味が変わる。値の前（!a）は「否定」。値の後ろ（a!）は「null ではないと TypeScript に伝える」という別の書き方。!== は「等しくない」。"
  },
  "nonNull": {
    "group": "main",
    "lang": "TS",
    "title": "値! null ではないと伝える（非 null アサーション）",
    "desc": "値の後ろに ! を付けると、「ここでは null や undefined（値が無いことを表す値）ではない」と TypeScript に伝えられる。その値の型から null と undefined が外れる。",
    "why": "「必ずある」と分かっているのに、型の上では null かもしれないものを扱うときに使う。",
    "equiv": "const el = document.getElementById(\"app\")!;\n// ↑ は、型の上では ↓ と同じ扱い\nconst el = document.getElementById(\"app\") as HTMLElement;",
    "example": "const el = document.getElementById(\"app\");  // 型は HTMLElement | null（要素か null）\nconst el2 = document.getElementById(\"app\")!; // 型は HTMLElement",
    "note": "TypeScript に伝えるだけで、実際には調べない。本当は null だったら、動かしたときにエラーになる。なるべく if (el) {} のように確かめる書き方を使う。値の前の !（!a）は「否定」で、別もの。"
  },
  "definite": {
    "group": "main",
    "lang": "TS",
    "title": "名前!: 必ず値が入る（確定代入アサーション）",
    "desc": "クラス（オブジェクトの設計図）のプロパティや変数の名前の後ろに ! を付けると、「最初は値が無いが、使う前に必ず値を入れる」と TypeScript に伝えられる。",
    "why": "値を入れるのが別のメソッド（クラスの中の関数）の中など、TypeScript が「値が入っているか」を見抜けない場面で使う。",
    "example": "class Foo {\n  name!: string; // 最初は無いが、init() で必ず入れる\n  init() { this.name = \"a\"; }\n}",
    "note": "名前!: は「必ず入る」、名前?: は「無くてもよい」。値の前の !（!a）は「否定」で、別もの。"
  },
  "optional": {
    "group": "main",
    "lang": "TS",
    "title": "?: 省略できる",
    "desc": "型の中のプロパティや、関数の引数の名前の後ろに ? を付けると、「無くてもよい」という意味になる。その値の型は「書いた型 | undefined」（書いた型か、値が無いか）になる。",
    "why": "必ずしも渡さなくてよい設定やオプションを表すときに使う。",
    "example": "type User = {\n  name: string;  // 必ずある\n  age?: number;  // 無くてもよい（型は number | undefined）\n};\nconst a: User = { name: \"太郎\" };  // OK: age は省ける\n\nfunction greet(name?: string) {}\ngreet();         // OK: 引数を省ける",
    "note": "省略できる値を使うときは、undefined かもしれないので user.age?.toString() や user.age ?? 0 のように扱う。?: の ? は、三項演算子（a ? b : c）や ?.（無ければ読まない）の ? とは別もの。"
  },
  "defaultParam": {
    "group": "main",
    "lang": "JS",
    "title": "= 初期値（デフォルト値）",
    "desc": "引数や分割代入で、値が渡されなかった（undefined だった）ときに使う値を、= の後ろに書く。",
    "why": "省略されることが多い引数に、ふつう使う値を決めておくときに使う。",
    "equiv": "function greet(name = \"ゲスト\") {}\n// ↑ は ↓ とほぼ同じ\nfunction greet(name?: string) {\n  if (name === undefined) name = \"ゲスト\";\n}",
    "example": "function greet(name = \"ゲスト\") {\n  return `こんにちは ${name}`;\n}\ngreet();       // \"こんにちは ゲスト\"\ngreet(\"太郎\"); // \"こんにちは 太郎\"\n\nconst { size = 10 } = options; // options.size が無ければ 10",
    "note": "null を渡したときは初期値にならず、null のまま。初期値になるのは undefined のときだけ。{ size = 10 } は「無ければ 10」、{ size: s } は「size を s という名前で取り出す」。= と : を取り違えない。"
  },
  "template": {
    "group": "main",
    "lang": "JS",
    "title": "`...${ }` テンプレート文字列",
    "desc": "バッククォート ` で囲んだ文字列。中に ${ } を書くと、その中の式（変数や計算など、値になるもの）の値が文字列に埋め込まれる。改行もそのまま書ける。",
    "why": "文字列と変数をつなぐときに、+ でつなぐより読みやすい。URL やメッセージを組み立てるときによく使う。",
    "equiv": "const msg = `こんにちは、${name}さん`;\n// ↑ は ↓ と同じ\nconst msg = \"こんにちは、\" + name + \"さん\";",
    "example": "const name = \"太郎\";\nconst msg = `こんにちは、${name}さん`; // \"こんにちは、太郎さん\"\nconst url = `/api/users/${id}`;\nconst text = `合計: ${price * count} 円`; // 計算もできる\nconst multi = `1 行目\n2 行目`;  // 改行もそのまま",
    "note": "` （バッククォート）は ' （シングルクォート）と形が似ているので注意。\" や ' で囲んだ文字列の中に ${ } を書いても、埋め込まれずにそのままの文字になる。"
  },
  "asyncFn": {
    "group": "main",
    "lang": "JS",
    "title": "async 非同期関数",
    "desc": "関数の前に async を付けると、その中で await（結果が届くまで待つ）が使えるようになる。async を付けた関数の戻り値は、必ず Promise（あとで結果が届く入れ物）になる。",
    "why": "通信・DB の読み書き・ファイルの読み込みなど、結果が届くまで時間がかかる処理を、上から順に読める形で書くために使う。",
    "equiv": "async function load() {\n  const res = await fetch(url);\n  return res.json();\n}\n// ↑ は ↓ と同じ意味（then でつなぐ書き方）\nfunction load() {\n  return fetch(url).then((res) => res.json());\n}",
    "example": "async function loadUser(id: string) {\n  const res = await fetch(`/api/users/${id}`); // 届くまで待つ\n  const user = await res.json();               // 中身を読むのも待つ\n  return user;  // 呼んだ側には Promise として返る\n}\n\nconst handler = async () => {}; // アロー関数にも付けられる",
    "note": "async 関数の結果を使うには、呼んだ側でも await するか、.then() を使う。await を忘れると、中身ではなく Promise が入ってしまう。"
  },
  "await": {
    "group": "main",
    "lang": "JS",
    "title": "await 結果を待つ",
    "desc": "Promise（あとで結果が届く入れ物）の前に await を付けると、結果が届くまでその関数の続きを止めて待ち、届いた中身を返す。async を付けた関数の中で使う。",
    "why": "時間のかかる処理の結果を、次の行ですぐに使いたいときに使う。",
    "example": "const user = await getUser(id); // 届くまで待ってから、user に入れる\nconsole.log(user.name);         // ここでは user はもう届いている\n\n// 2 つを同時に始めて、両方を待つ\nconst [a, b] = await Promise.all([getA(), getB()]);",
    "note": "待っている間も、ほかの処理（画面の操作や、別のリクエスト）は止まらない。止まるのは、その async 関数の続きだけ。await した処理が失敗すると、エラー（例外）が発生する。try / catch で受け取る。"
  },
  "asExpr": {
    "group": "main",
    "lang": "TS",
    "title": "as 型アサーション",
    "desc": "値 as 型 と書くと、「この値はこの型として扱って」と TypeScript に伝えられる。値そのものは何も変わらない。",
    "why": "JSON.parse（文字列から JSON のデータを作る）の結果など、TypeScript が型を知らない値に、型を付けるときに使う。",
    "example": "const data = JSON.parse(text) as User; // data を User 型として扱う\nconst input = event.target as HTMLInputElement;",
    "note": "TypeScript に伝えるだけで、確かめも変換もしない。本当は違う形のデータでもエラーにならないので、外から来たデータは Zod（データの形を確かめるライブラリ）で調べるほうが安全。import { a as b } の as（名前を変える）や、as const とは別の意味。"
  },
  "asConst": {
    "group": "main",
    "lang": "TS",
    "title": "as const",
    "desc": "値の後ろに as const を付けると、2 つのことが起きる。中身を書き換えられなく（readonly に）なる。型が string のような広い型ではなく、\"operator\" のような値そのものになる。",
    "why": "決まった値の一覧（定数）を作り、そこから型を作るときに使う。一覧を 1 か所に書けば、値と型の両方に使える。",
    "example": "const IDS = [\"operator\", \"caller\"];          // 型は string[]（文字列の配列）\nconst IDS2 = [\"operator\", \"caller\"] as const; // 型は readonly [\"operator\", \"caller\"]\n\ntype Id = (typeof IDS2)[number]; // \"operator\" | \"caller\"（一覧のどれか）\nIDS2.push(\"x\"); // エラー: 書き換えられない",
    "note": "変数を作る const とは別もの。as const は値の後ろに書く。"
  },
  "satisfies": {
    "group": "main",
    "lang": "TS",
    "title": "satisfies",
    "desc": "値 satisfies 型 と書くと、値がその型に合っているかだけを確かめる。値の型は、書いた値から TypeScript が自動で決めた型（型推論の結果）がそのまま残る。",
    "why": "型に合っているかは確かめたいが、もっと詳しい型（どんなキーがあるかなど）も残したいときに使う。",
    "example": "const routes = {\n  home: \"/\",\n  about: \"/about\",\n} satisfies Record<string, string>;\n// 値が全部文字列かは確かめられる\n// routes の型は { home: string; about: string } のまま\nroutes.foo; // エラー: foo というキーは無い\n\n// 型注釈（: 型）で書くと、どんなキーでも OK な型になり、routes.foo もエラーにならない",
    "note": "as と違い、合わないときはエラーになる。as は「この型として扱って」、satisfies は「この型に合っているか確かめて」。"
  },
  "generics": {
    "group": "main",
    "lang": "TS",
    "title": "<T> ジェネリクス",
    "desc": "型を、引数のように使うときに指定できるようにする書き方。< > の中に型を書く。T は「何かの型」を表す仮の名前で、使うときに具体的な型が入る。",
    "why": "中身の型だけが違う同じ処理（配列・Promise・useState など）を、型の確かめを保ったまま使い回すために使う。",
    "example": "const ids: Array<string> = [];         // 文字列の配列\nconst p: Promise<User> = getUser();    // あとで User が届く\nconst [n, setN] = useState<number>(0); // 数の状態\n\n// 自分で作る: どんな型の配列でも、その要素の型を返す\nfunction first<T>(list: T[]): T {\n  return list[0];\n}\nfirst([1, 2]);     // T は number、戻り値も number\nfirst([\"a\", \"b\"]); // T は string",
    "note": "多くの場合、< > を書かなくても、TypeScript が渡した値から型を自動で決めてくれる（型推論）。< > はほかの意味でも使う。<div> や <Button /> は画面の部品（JSX）、a < b は「より小さい」。名前の直後に型が入っていればジェネリクス。"
  },
  "typeAlias": {
    "group": "main",
    "lang": "TS",
    "title": "type 型に名前を付ける",
    "desc": "type 名前 = 型 の形で、型（値の種類や形）に名前を付ける。付けた名前は、ほかの場所で型として使える。",
    "why": "同じ形のデータを何度も扱うとき、毎回書かずに名前で使える。データの形が 1 か所にまとまるので、直すのも楽になる。",
    "example": "type User = {\n  id: string;\n  name: string;\n};\ntype Status = \"ok\" | \"error\"; // | は「または」。\"ok\" か \"error\" のどちらか\n\nconst u: User = { id: \"1\", name: \"太郎\" };\nfunction show(s: Status) {}",
    "note": "import type { User } の type は「型だけを読み込む」という意味で、型に名前を付ける type とは別の使い方。"
  },
  "interface": {
    "group": "main",
    "lang": "TS",
    "title": "interface",
    "desc": "オブジェクトの形（どんな名前のプロパティを、どんな型で持つか）を決める型。type とほぼ同じ役割。",
    "why": "よくある作りでは、repository（DB を読み書きする部品）や provider（外のサービスを呼ぶ部品）が持つべきメソッド（オブジェクトが持つ関数）の一覧を interface で書く。名前を I から始めることもある（IUserRepository など）。",
    "example": "interface User {\n  id: string;\n  name: string;\n}\ninterface Admin extends User { // User に足して作る\n  role: string;\n}\n\ninterface IUserRepository {\n  findById(id: string): Promise<User | undefined>;\n}",
    "note": "type との違い: interface は extends で別の型に足して作れる。同じ名前で 2 回書くと 1 つに合わさる。type は | や & で型を組み合わせられる。"
  },
  "union": {
    "group": "main",
    "lang": "TS",
    "title": "A | B ユニオン型",
    "desc": "A か B のどちらかの型。| でいくつでもつなげられる。",
    "why": "決まった値の一覧（\"ok\" | \"error\" など）や、「文字列か undefined」のように、いくつかの型を取りうる値を表すときに使う。",
    "example": "type Status = \"ok\" | \"error\" | \"loading\";\nlet s: Status = \"ok\";\ns = \"foo\"; // エラー: 一覧に無い\n\nlet id: string | number = 1; // 文字列か数\nid = \"a\";                    // OK",
    "note": "ユニオン型の値を使うときは、if (typeof id === \"string\") {} のように確かめる。すると if の中では、id は string だと TypeScript が分かる（型の絞り込み）。| が 2 つの || は「または」の演算子で、別もの。"
  },
  "intersection": {
    "group": "main",
    "lang": "TS",
    "title": "A & B 交差型",
    "desc": "A と B の両方を満たす型。オブジェクトの型なら、A と B の両方のプロパティを持つ型になる。",
    "why": "既にある型に、プロパティを足した型を作るときに使う。",
    "example": "type User = { id: string };\ntype Admin = User & { role: string };\n// Admin は { id: string; role: string }",
    "note": "& が 2 つの && は「かつ」の演算子で、別もの。"
  },
  "typeofExpr": {
    "group": "main",
    "lang": "JS",
    "title": "typeof 値の種類",
    "desc": "typeof 値 は、値の種類を \"string\"（文字列）・\"number\"（数）・\"boolean\"（true か false）・\"object\"・\"function\"・\"undefined\" などの文字列で返す。",
    "why": "値の種類によって処理を分けるときに使う。TypeScript は if の中で、その値の型を絞り込んでくれる。",
    "example": "typeof \"a\"   // \"string\"\ntypeof 1     // \"number\"\ntypeof null  // \"object\"（昔からの決まりで、null は object になる）\n\nif (typeof x === \"string\") {\n  x.toUpperCase(); // ここでは x は string\n}",
    "note": "type Config = typeof config のように型を書く場所にある typeof は、変数から型を取り出す別の書き方。"
  },
  "typeofType": {
    "group": "main",
    "lang": "TS",
    "title": "typeof 変数から型を取り出す",
    "desc": "型を書く場所で typeof 変数 と書くと、その変数の型を取り出せる。",
    "why": "値（定数やオブジェクト）を先に書き、そこから型を作るときに使う。値と型を二重に書かずに済む。",
    "example": "const config = { port: 80, host: \"localhost\" };\ntype Config = typeof config; // { port: number; host: string }\n\nconst IDS = [\"a\", \"b\"] as const;\ntype Id = (typeof IDS)[number]; // \"a\" | \"b\"",
    "note": "if (typeof x === \"string\") のように値の位置にある typeof は、値の種類を文字列で返す別もの。type の行や : の後ろなど、型を書く場所にあるかどうかで見分ける。"
  },
  "keyof": {
    "group": "main",
    "lang": "TS",
    "title": "keyof キーの一覧の型",
    "desc": "keyof 型 は、そのオブジェクトの型が持つキー（プロパティの名前）を集めて、「そのどれか」という型を作る。",
    "why": "「オブジェクトのキーのどれか」だけを受け取る関数を作るときなどに使う。",
    "example": "type User = { id: string; name: string };\ntype Key = keyof User; // \"id\" | \"name\"（どちらか）\n\nfunction get(user: User, key: keyof User) {\n  return user[key];\n}\nget(u, \"name\"); // OK\nget(u, \"age\");  // エラー: User に age は無い"
  },
  "indexedAccess": {
    "group": "main",
    "lang": "TS",
    "title": "T[K] 型の一部を取り出す",
    "desc": "型[\"キー\"] と書くと、その型の中の、そのキーのプロパティの型を取り出せる。配列の型に [number] と書くと、要素の型になる。",
    "why": "既にある型の一部を使い回すときに使う。",
    "example": "type User = { id: string; tags: string[] };\ntype Id = User[\"id\"];      // string\ntype Tags = User[\"tags\"];  // string[]\n\nconst IDS = [\"a\", \"b\"] as const;\ntype Item = (typeof IDS)[number]; // \"a\" | \"b\"（配列の要素の型）",
    "note": "見た目は値の obj[key]（プロパティを読む）と同じ。type の行など、型を書く場所にあればこの意味。"
  },
  "arrayType": {
    "group": "main",
    "lang": "TS",
    "title": "T[] 配列の型",
    "desc": "型の後ろに [] を付けると、その型の値が並んだ配列の型になる。Array<T> と同じ意味。",
    "example": "const names: string[] = [\"a\", \"b\"];  // 文字列の配列\nconst nums: Array<number> = [1, 2];  // 同じ意味の書き方\nconst users: User[] = [];            // User の配列",
    "note": ": の後ろ（型を書く場所）の [] は配列の型。= の後ろの [] は、空の配列という値。"
  },
  "mapped": {
    "group": "main",
    "lang": "TS",
    "title": "{ [K in ...]: ... } マップ型",
    "desc": "キーの一覧（\"a\" | \"b\" のような型）から、それぞれのキーを持つ新しいオブジェクトの型を作る。K に 1 つずつキーが入り、: の後ろの型が当てはめられる。",
    "why": "キーの一覧は同じで、値の型だけを変えた型を作るときに使う。",
    "example": "type Key = \"a\" | \"b\";\ntype Flags = { [K in Key]: boolean };\n// { a: boolean; b: boolean }\n\ntype Same = { [K in Key]: K };\n// { a: \"a\"; b: \"b\" }",
    "note": "ここの in は型を作るためのもの。値の \"a\" in obj（キーがあるか調べる）や for...in とは別もの。"
  },
  "condType": {
    "group": "main",
    "lang": "TS",
    "title": "A extends B ? X : Y 条件型",
    "desc": "型の世界の三項演算子。A が B に当てはまれば X、そうでなければ Y という型になる。",
    "why": "受け取った型によって、結果の型を変えたいときに使う。ライブラリの型定義でよく見る。",
    "example": "type IsString<T> = T extends string ? true : false;\ntype A = IsString<\"x\">; // true\ntype B = IsString<1>;   // false",
    "note": "? と : は値の三項演算子と同じ形だが、ここでは型を選ぶ。extends も、クラスを引き継ぐ意味ではなく「当てはまるか」を調べる意味。"
  },
  "computedProp": {
    "group": "main",
    "lang": "JS",
    "title": "{ [式]: 値 } 計算されたプロパティ名",
    "desc": "オブジェクトを作るとき、プロパティの名前を [ ] で囲むと、その中の式（変数など、値になるもの）の値が名前になる。",
    "why": "プロパティの名前が変数に入っているときに使う。",
    "equiv": "const obj = { [key]: \"太郎\" };\n// ↑ は ↓ と同じ\nconst obj: Record<string, string> = {};\nobj[key] = \"太郎\";",
    "example": "const key = \"name\";\nconst obj = { [key]: \"太郎\" };   // { name: \"太郎\" }\nconst obj2 = { [`${key}2`]: 1 }; // { name2: 1 }",
    "note": "{ key: \"太郎\" } と書くと、名前は文字どおり \"key\" になる。変数 key の中身を名前にしたいときだけ [ ] で囲む。"
  },
  "elementAccess": {
    "group": "main",
    "lang": "JS",
    "title": "obj[key] 要素を読む",
    "desc": "配列なら [番号] で、その番号の要素（0 から数える）を読む。オブジェクトなら [\"名前\"] で、その名前のプロパティを読む。",
    "why": "番号やプロパティの名前が変数に入っているときに使う。名前が決まっていれば obj.name と書ける。",
    "example": "const list = [\"a\", \"b\"];\nlist[0];               // \"a\"（最初は 0 番目）\nlist[list.length - 1]; // 最後の要素\n\nconst user = { name: \"太郎\" };\nconst key = \"name\";\nuser[key];             // \"太郎\"（user.name と同じ）",
    "note": "無い番号やキーを読むと undefined（値が無いことを表す値）になる。[\"a\", \"b\"] のように前に名前が無い [ ] は、配列を作る書き方。"
  },
  "jsxElement": {
    "group": "main",
    "lang": "React",
    "title": "<Foo /> JSX の要素",
    "desc": "JavaScript の中に、HTML のような形で画面の部品を書く React の書き方（JSX）。大文字で始まるタグは自分で作った部品（コンポーネント。画面の一部を返す関数）、小文字で始まるタグは HTML のタグ。",
    "why": "画面の見た目を、HTML に近い形で分かりやすく書くために使う。",
    "equiv": "<Button onClick={save}>保存</Button>\n// ↑ は、変換されると ↓ のような関数の呼び出しになる\njsx(Button, { onClick: save, children: \"保存\" })",
    "example": "<div className=\"card\">\n  <h2>{title}</h2>\n  <Button onClick={save}>保存</Button>\n  <input value={text} />\n</div>\n// div・h2・input: 小文字なので HTML のタグ（class は className と書く）\n// Button: 大文字なので自分で作ったコンポーネント\n// {title}: { } で値を埋め込む\n// <input … />: 中身が無いタグは /> で閉じる",
    "note": "タグに書いた属性（onClick={save} など）は、props というオブジェクトにまとめて、コンポーネントに渡される。HTML の class は className、for は htmlFor と書く。< > はほかの意味でも使う。Array<string> の < > は型を指定するジェネリクス、a < b は「より小さい」。"
  },
  "jsxExpr": {
    "group": "main",
    "lang": "React",
    "title": "{ } JSX に式を埋め込む",
    "desc": "JSX（React で画面を書く書き方）の中で { } で囲むと、その中の式（変数や計算など、値になるもの）の値を表示したり、属性に渡したりできる。",
    "why": "変数の値・計算結果・条件による表示の切り替え・配列から作った一覧などを、画面に出すときに使う。",
    "example": "<p>{user.name}</p>     // 変数の値を表示\n<p>{price * 2} 円</p>  // 計算した値\n<button onClick={() => save()}>保存</button> // 関数を渡す\n<div>{isOpen && <Dialog />}</div>           // 条件で表示\n<ul>{items.map((i) => <li key={i.id}>{i.label}</li>)}</ul> // 一覧",
    "note": "{ } の中に書けるのは式（値になるもの）だけ。if 文や for 文は書けないので、三項演算子・&&・map を使う。style={{ color: \"red\" }} の { } は 2 重になっている。外側は JSX の埋め込み、内側はオブジェクト。"
  },
  "jsxFragment": {
    "group": "main",
    "lang": "React",
    "title": "<> </> フラグメント",
    "desc": "複数の要素を、余計なタグ（div など）を足さずに 1 つにまとめる。",
    "why": "コンポーネントが返せる要素は、一番外側に 1 つだけ。複数を並べて返したいときに、これで包む。",
    "example": "return (\n  <>\n    <Header />\n    <Main />\n  </>\n);"
  },
  "export": {
    "group": "main",
    "lang": "JS",
    "title": "export",
    "desc": "変数・関数・クラス・型の前に export を付けると、ほかのファイルから import（読み込み）して使えるようになる。export default は、そのファイルの代表を 1 つだけ決める。",
    "why": "コードをファイルに分けて、必要なところで使い回すために使う。export しないものは、そのファイルの中でだけ使える。",
    "example": "// a.ts\nexport const MAX = 10;\nexport function add(a: number, b: number) { return a + b; }\nexport default function App() {}\n\n// b.ts\nimport App, { MAX, add } from \"./a\"; // default のものは { } の外に書く"
  },
  "import": {
    "group": "main",
    "lang": "JS",
    "title": "import",
    "desc": "ほかのファイルや、インストールしたライブラリから、export されたものを読み込む。{ } の中に名前を書くと、その名前のものを読み込む（名前付き import）。",
    "why": "ほかのファイルで作った関数や型を使うために使う。",
    "example": "import { useState } from \"react\";    // ライブラリから\nimport { MAX } from \"./config\";       // 同じフォルダのファイルから\nimport App from \"./App\";              // default のものを読み込む\nimport type { User } from \"./types\";  // 型だけを読み込む\nimport * as path from \"node:path\";    // 全部をまとめて path という名前で",
    "note": "import type は型だけを読み込むので、動かすときには消える。from の後ろが \"./\" や \"../\" で始まれば自分のファイル、そうでなければライブラリ。import { a } の { } は分割代入に似ているが、読み込む名前を並べるための書き方。"
  },
  "importAs": {
    "group": "main",
    "lang": "JS",
    "title": "as 名前を変えて読み込む",
    "desc": "import や export で、名前の後ろに as 別の名前 と書くと、その別の名前で使える。",
    "why": "名前がぶつかるときや、もっと分かりやすい名前にしたいときに使う。",
    "example": "import { format as formatDate } from \"date-fns\";\nformatDate(new Date(), \"yyyy-MM-dd\");\n\nimport * as fs from \"node:fs\"; // 全部をまとめて fs という名前で",
    "note": "値 as 型（型として扱わせる）や as const とは別の意味。"
  },
  "new": {
    "group": "main",
    "lang": "JS",
    "title": "new",
    "desc": "クラス（オブジェクトの設計図）から、新しいオブジェクトを作る。作ったものを「インスタンス」と呼ぶ。new クラス名(引数) と書くと、クラスの constructor（作るときに最初に動く関数）が呼ばれる。",
    "why": "よくある作りでは、組み立て役のファイル（container.ts など）で repository（DB を読み書きする部品）や service（処理をまとめた部品）を new して組み立てる。",
    "example": "const now = new Date();                 // 今の日時のオブジェクト\nconst service = new UserService(repo);  // repo を渡して service を作る\nconst err = new Error(\"見つかりません\");"
  },
  "class": {
    "group": "main",
    "lang": "JS",
    "title": "class",
    "desc": "オブジェクトの設計図。データ（プロパティ）と、それを扱う関数（メソッド）をまとめて書く。new で設計図から実体（インスタンス）を作る。",
    "why": "よくある作りでは、service・repository・provider をクラスで書く。使う部品は constructor（作るときに最初に動く関数）で受け取る。",
    "example": "class Counter {\n  count = 0;                            // プロパティ\n  constructor(private step: number) {}  // new のときに最初に動く\n  increment() {                         // メソッド\n    this.count += this.step;  // this は作られたインスタンス自身。+= は足して入れ直す\n  }\n}\nconst c = new Counter(2);\nc.increment(); // c.count は 2",
    "note": "constructor(private step: number) は、受け取った引数を同じ名前のプロパティ this.step に入れる短い書き方（引数プロパティ）。"
  },
  "extends": {
    "group": "main",
    "lang": "JS",
    "title": "extends",
    "desc": "使う場所で意味が少し変わる。クラスでは、親のクラスを引き継いだ子のクラスを作る。interface では、別の型にプロパティを足して新しい型を作る。<T extends X> では「T は X に当てはまる型だけ」という制限になる。",
    "example": "class Admin extends User {}           // User を引き継ぐ\ninterface B extends A { x: number }   // A に x を足す\nfunction f<T extends string>(x: T) {} // T は文字列の型だけ"
  },
  "implements": {
    "group": "main",
    "lang": "TS",
    "title": "implements",
    "desc": "クラスが、その interface の形（持つべきメソッドとプロパティ）を満たしているかを、TypeScript に確かめさせる。",
    "why": "よくある作りでは、実装のフォルダ（infrastructures など）のクラスが、domain フォルダの interface を implements する（DrizzleUserRepository implements IUserRepository など）。足りないメソッドがあるとエラーで分かる。",
    "example": "interface IUserRepository {\n  findById(id: string): Promise<User | undefined>;\n}\nclass DbUserRepository implements IUserRepository {\n  async findById(id: string): Promise<User | undefined> {\n    return undefined; // 本当はここで DB から読む\n  }\n}",
    "note": "extends は中身を引き継ぐ。implements は形を満たしているかを確かめるだけで、中身は引き継がない。"
  },
  "access": {
    "group": "main",
    "lang": "TS",
    "title": "private / protected / public",
    "desc": "クラスのプロパティやメソッドを、どこから使えるかを決める。private はクラスの中だけ、protected は子のクラスまで、public はどこからでも使える。何も書かなければ public。",
    "why": "クラスの外から勝手に触られたくないものを隠すために使う。",
    "example": "class Account {\n  private balance = 0;  // 外からは触れない\n  deposit(n: number) { this.balance += n; }\n}\nconst a = new Account();\na.balance; // エラー: private"
  },
  "readonly": {
    "group": "main",
    "lang": "TS",
    "title": "readonly",
    "desc": "プロパティの前に readonly を付けると、最初に値を入れたあとは書き換えられなくなる。",
    "why": "constructor で受け取った部品を private readonly にして、あとから差し替えられないようにする書き方がよく使われる。",
    "example": "class Service {\n  constructor(private readonly repo: IRepo) {}\n  // this.repo = other; はエラー\n}\n\ntype Point = { readonly x: number };",
    "note": "const は変数に付け、readonly はプロパティに付ける。"
  },
  "static": {
    "group": "main",
    "lang": "JS",
    "title": "static",
    "desc": "インスタンス（new で作ったもの）ではなく、クラスそのものに付くプロパティやメソッド。new しなくても クラス名.名前 で使える。",
    "example": "class MathUtil {\n  static double(x: number) { return x * 2; }\n}\nMathUtil.double(2); // 4（new しなくてよい）"
  },
  "enum": {
    "group": "main",
    "lang": "TS",
    "title": "enum 列挙型",
    "desc": "決まった値の一覧に、まとめて名前を付ける TypeScript の書き方。",
    "example": "enum Color { Red, Green }\nColor.Red   // 0\nColor.Green // 1",
    "note": "TypeScript では enum の代わりに、as const の配列とユニオン型（A | B）で一覧を表すことも多い。"
  },
  "forOf": {
    "group": "main",
    "lang": "JS",
    "title": "for (... of ...)",
    "desc": "配列などの要素を、前から 1 つずつ取り出して繰り返す。of の右が配列、左の変数に要素が 1 つずつ入る。",
    "why": "配列の全部の要素に、同じ処理をするときに使う。途中で break や return で抜けられる。",
    "equiv": "for (const item of list) {}\n// ↑ は ↓ と同じ\nfor (let i = 0; i < list.length; i++) {\n  const item = list[i];\n}",
    "example": "const list = [\"a\", \"b\"];\nfor (const item of list) {\n  console.log(item); // \"a\"、次に \"b\"\n}\n\nfor (const [i, item] of list.entries()) {} // 番号も一緒に",
    "note": "of は「中身」、in は「キー（番号や名前）」を取り出す。配列には of を使う。"
  },
  "forIn": {
    "group": "main",
    "lang": "JS",
    "title": "for (... in ...)",
    "desc": "オブジェクトのキー（プロパティの名前）を 1 つずつ取り出して繰り返す。",
    "example": "const user = { name: \"太郎\", age: 20 };\nfor (const key in user) {\n  console.log(key); // \"name\"、次に \"age\"\n}",
    "note": "配列に使うと、番号が文字列（\"0\"・\"1\"）で出るなど分かりにくい。配列には for...of を使う。"
  },
  "inOp": {
    "group": "main",
    "lang": "JS",
    "title": "in",
    "desc": "\"キー\" in オブジェクト は、そのオブジェクトにそのキー（プロパティの名前）があれば true になる。",
    "why": "オブジェクトの形によって処理を分けるときに使う。TypeScript は if の中で、その値の型を絞り込んでくれる。",
    "example": "if (\"error\" in result) {\n  console.log(result.error); // ここでは result に error がある\n}",
    "note": "for (const k in obj) の in（キーを順に取り出す）や、型の { [K in Key]: … } の in とは別の使い方。"
  },
  "instanceofOp": {
    "group": "main",
    "lang": "JS",
    "title": "instanceof",
    "desc": "値 instanceof クラス は、その値がそのクラス（またはその子のクラス）から new で作られたものなら true になる。",
    "why": "catch で受け取ったエラーの種類を調べるときによく使う。",
    "example": "try {\n  // …\n} catch (e) {\n  if (e instanceof Error) console.error(e.message);\n}"
  },
  "tryCatch": {
    "group": "main",
    "lang": "JS",
    "title": "try / catch / finally",
    "desc": "try の中でエラー（例外）が起きると、try の残りを飛ばして catch に移る。catch (e) の e に、起きたエラーが入る。finally の中は、エラーがあってもなくても最後に必ず動く。",
    "why": "失敗するかもしれない処理（通信・DB・JSON の読み取りなど）で、エラーで全体が止まらないようにするために使う。",
    "example": "try {\n  await save();          // 失敗するかもしれない\n  showMessage(\"保存しました\");\n} catch (e) {\n  console.error(e);      // 失敗したときだけ動く\n} finally {\n  setLoading(false);     // どちらでも最後に動く\n}",
    "note": "await を付けずに呼んだ async 関数の失敗は、try / catch では受け取れない。"
  },
  "throw": {
    "group": "main",
    "lang": "JS",
    "title": "throw",
    "desc": "エラー（例外）を発生させる。throw した場所で処理が止まり、呼び出し元をさかのぼって、いちばん近い catch に移る。",
    "why": "処理を続けられない異常（見つからない・入力が正しくないなど）を、呼び出し元に知らせるために使う。",
    "example": "function find(id: string) {\n  const user = users.get(id);\n  if (!user) throw new Error(\"見つかりません\"); // !user は「user が無ければ」\n  return user;\n}"
  },
  "function": {
    "group": "main",
    "lang": "JS",
    "title": "function",
    "desc": "関数（処理をまとめて名前を付けたもの）を作る。( ) の中が受け取る値（引数）、{ } の中が処理。return で結果（戻り値）を返す。",
    "why": "同じ処理を何度も使うときや、処理に名前を付けて分かりやすくするときに使う。",
    "example": "function add(a: number, b: number): number {\n  return a + b;\n}\nadd(1, 2); // 3"
  },
  "return": {
    "group": "main",
    "lang": "JS",
    "title": "return",
    "desc": "関数の結果を呼び出し元に返して、その関数を終わらせる。return より後ろの行は動かない。",
    "why": "計算した結果を返すとき、または条件に合わないときに途中で抜けるとき（早期リターン）に使う。",
    "example": "function isAdult(age: number) {\n  return age >= 18;   // true か false を返す\n}\n\nfunction save(data?: Data) {\n  if (!data) return;  // data が無ければ、ここで終わる\n  // …\n}",
    "note": "return; のように値を書かないと、undefined（値が無いことを表す値）を返す。"
  },
  "fromKw": {
    "group": "basic",
    "lang": "JS",
    "title": "from（どこから読み込むか）",
    "desc": "import や export の後ろに書いて、どのファイル・どのライブラリから読み込むかを示す。\"./x.js\" や \"../\" で始まるのは自分たちのファイル、\"hono\" のような名前はライブラリ（node_modules に入れたもの）。",
    "example": "import { Hono } from \"hono\";                 // ライブラリから\nimport { logger } from \"../../lib/logger.js\"; // 自分たちのファイルから",
    "note": "ファイル名の .js は、TypeScript のファイル（.ts）を指していても .js と書く決まり（動かすときは .js に変わるため）。"
  },
  "basicType": {
    "group": "basic",
    "lang": "TS",
    "title": "number・string などの基本の型",
    "desc": "値の種類を表す、最初から用意されている型の名前。number は数、string は文字列、boolean は true か false、unknown は「まだ何か分からない値」（使う前に確かめる）、any は「何でもよい」（型のチェックをしない）、never は「あり得ない」、object はオブジェクト。",
    "example": "function add(a: number, b: number): number {\n  return a + b;\n}\nlet name: string = \"山田\";\nlet done: boolean = false;",
    "note": "型の名前なので、値としては使えない（number + 1 とは書けない）。String や Number のような大文字で始まるものは別物で、型にはふつう小文字のほうを使う。"
  },
  "comment": {
    "group": "basic",
    "lang": "JS",
    "title": "// や /* */（コメント）",
    "desc": "コメント（説明書き）。プログラムとしては動かず、読む人のためのメモ。// はその行の終わりまで、/* から */ までは何行でもコメントになる。JSX（画面の部品）の中では {/* … */} と書く。",
    "example": "// ここは動かない\nconst a = 1; // 行の途中からでも書ける\n/* 何行でも\n   書ける */",
    "note": "/** */（* が 2 つ）は JSDoc というコメントで、関数や型の説明を書く。その名前にマウスを置くと、ホバーにこの説明が出る。行の頭の * は、複数行のコメントを見やすくするための飾り。"
  },
  "assign": {
    "group": "basic",
    "lang": "JS",
    "title": "= （代入）",
    "desc": "右の値を、左の名前（変数やプロパティ）に入れる。「等しい」という意味ではない。",
    "example": "let count = 0;      // count に 0 を入れる\ncount = count + 1;  // count に「今の count + 1」を入れ直す",
    "note": "等しいかを比べる記号は === 。= は 1 つ、=== は 3 つで、意味がまったく違う。"
  },
  "compoundAssign": {
    "group": "basic",
    "lang": "JS",
    "title": "+= -= など（計算して入れ直す）",
    "desc": "左の値に右の値を計算した結果を、左に入れ直す。a += 1 は a = a + 1 と同じ。",
    "equiv": "total = total + price;",
    "example": "total += price;   // total = total + price と同じ\nname ||= \"未設定\"; // name が空（false とみなす値）なら \"未設定\" を入れる"
  },
  "incDec": {
    "group": "basic",
    "lang": "JS",
    "title": "++ / -- （1 増やす・1 減らす）",
    "desc": "変数の値を 1 増やす（++）、または 1 減らす（--）書き方。",
    "equiv": "i = i + 1;",
    "example": "i++; // i を 1 増やす"
  },
  "arith": {
    "group": "basic",
    "lang": "JS",
    "title": "+ - * / % **（計算）",
    "desc": "足し算（+）・引き算（-）・掛け算（*）・割り算（/）・割った余り（%）・べき乗（**）。",
    "example": "const sum = a + b;\nconst half = n / 2;\nconst isEven = n % 2 === 0; // 2 で割った余りが 0 なら偶数",
    "note": "+ は文字列どうしだと「つなげる」になる（\"ab\" + \"c\" は \"abc\"）。数と文字列を + すると、文字列としてつながる。"
  },
  "compare": {
    "group": "basic",
    "lang": "JS",
    "title": "< > <= >=（大小を比べる）",
    "desc": "左と右の大きさを比べて、true（成り立つ）か false（成り立たない）を返す。<= は「以下」、>= は「以上」。",
    "example": "if (age >= 18) { … } // age が 18 以上なら",
    "note": "Promise<string> や <div> の < > は、比べる記号ではない（型の引数や JSX のタグ）。カッコの色分けで、組になっている < > は区別できる。"
  },
  "dot": {
    "group": "basic",
    "lang": "JS",
    "title": ". （プロパティ・メソッドを取り出す）",
    "desc": "左のオブジェクトが持っているもの（値＝プロパティ、関数＝メソッド）を、名前で取り出す。「〜の」と読むと分かりやすい。",
    "example": "user.name        // user の name\nc.req.valid(\"json\") // c の req の valid という関数を呼ぶ",
    "note": "?. は「左が無い（null や undefined）なら、そこで止める」版。数字の 1.5 の . は小数点。"
  },
  "comma": {
    "group": "basic",
    "lang": "JS",
    "title": ", （区切り）",
    "desc": "並べるものを区切る。関数に渡す値、配列の要素、オブジェクトの「名前: 値」の組などの間に置く。",
    "example": "add(1, 2)          // 渡す値を区切る\nconst list = [a, b, c];\nconst user = { id: 1, name: \"a\" };",
    "note": "最後の要素の後ろの , （末尾のカンマ）は、あっても無くても同じ。行を足したときの差分が見やすいので、付けることが多い。"
  },
  "semicolon": {
    "group": "basic",
    "lang": "JS",
    "title": "; （文の終わり）",
    "desc": "1 つの命令（文）の終わりを表す。日本語の「。」のようなもの。",
    "example": "const a = 1;\nconsole.log(a);",
    "note": "for ( ; ; ) の中の ; は、繰り返しの決まりの区切り。"
  },
  "objColon": {
    "group": "basic",
    "lang": "JS",
    "title": ": （オブジェクトの「名前: 値」）",
    "desc": "オブジェクトを作るときに、左の名前に右の値を組にする。",
    "example": "const user = { id: 1, name: \"山田\" }; // id という名前に 1、name に \"山田\"",
    "note": "変数や引数の後ろの : は「型注釈」で、意味が違う（const id: number は「id は数」という宣言）。条件 ? A : B の : は「そうでなければ」。"
  },
  "thisKw": {
    "group": "basic",
    "lang": "JS",
    "title": "this（自分自身）",
    "desc": "クラスの中で、今動いているオブジェクト（インスタンス）自身を指す。this.name は「自分の name」。",
    "example": "class Counter {\n  private count = 0;\n  up() {\n    this.count++; // 自分の count を 1 増やす\n  }\n}"
  },
  "superKw": {
    "group": "basic",
    "lang": "JS",
    "title": "super（親クラス）",
    "desc": "extends で受け継いだ親のクラスを指す。super(…) は親のコンストラクターを呼び、super.x() は親のメソッドを呼ぶ。",
    "example": "class AppError extends HTTPException {\n  constructor(status: number, message: string) {\n    super(status, { message }); // 親（HTTPException）の準備を先に行う\n  }\n}"
  },
  "ifElse": {
    "group": "basic",
    "lang": "JS",
    "title": "if / else（条件で分ける）",
    "desc": "( ) の中の条件が成り立つ（true の）ときだけ、後の処理を動かす。else の後は、成り立たないときに動く。",
    "example": "if (!result.ok) {\n  return error;     // 失敗のとき\n} else {\n  return result.word; // 成功のとき\n}",
    "note": "else if で、条件を続けて書ける。{ } が無い if は、すぐ後の 1 文だけが対象。"
  },
  "switchCase": {
    "group": "basic",
    "lang": "JS",
    "title": "switch / case / break（値で分ける）",
    "desc": "switch ( ) の値と同じ case の所から処理を始める。break でその switch を抜ける。どの case にも合わないときは default が動く。",
    "equiv": "if (kind === \"a\") { … } else if (kind === \"b\") { … } else { … }",
    "example": "switch (kind) {\n  case \"a\":\n    doA();\n    break;      // ここで抜ける\n  case \"b\":\n    doB();\n    break;\n  default:      // どれにも合わないとき\n    doOther();\n}",
    "note": "break を書き忘れると、次の case の処理まで続けて動く。"
  },
  "loop": {
    "group": "basic",
    "lang": "JS",
    "title": "for / while / break / continue（繰り返し）",
    "desc": "同じ処理を繰り返す。break は繰り返しをやめて抜け、continue はその回の残りを飛ばして次の回に進む。",
    "example": "for (let i = 0; i < 3; i++) { … } // i が 0, 1, 2 の 3 回\nwhile (queue.length > 0) { … }     // 条件が成り立つ間、繰り返す"
  },
  "nullUndef": {
    "group": "basic",
    "lang": "JS",
    "title": "null / undefined（値が無い）",
    "desc": "どちらも「値が無い」ことを表す。undefined は「まだ入っていない」、null は「無いことをわざと入れた」ときによく使う。",
    "example": "let found: User | undefined; // まだ入っていない\nconst parent = null;          // 無いことを表す",
    "note": "?. や ?? は、この 2 つ（null と undefined）をまとめて「無い」として扱う。"
  },
  "boolLit": {
    "group": "basic",
    "lang": "JS",
    "title": "true / false（真偽）",
    "desc": "「成り立つ（true）」「成り立たない（false）」の 2 つだけの値。if の条件などに使う。",
    "example": "const isDone = false;\nif (isDone) { … }"
  },
  "varKw": {
    "group": "basic",
    "lang": "JS",
    "title": "var（古い変数の宣言）",
    "desc": "変数を作る古い書き方。今は const（入れ直さない）か let（入れ直す）を使う。",
    "example": "const a = 1; // こちらを使う"
  },
  "voidKw": {
    "group": "basic",
    "lang": "JS・TS",
    "title": "void",
    "desc": "型の void は「何も返さない」。式の前の void は「この式の結果を使わない」という印（Promise を待たずに捨てるときなど）。",
    "example": "function log(): void { … }   // 何も返さない関数\nvoid sendLater();               // 結果を待たない"
  },
  "deleteKw": {
    "group": "basic",
    "lang": "JS",
    "title": "delete（プロパティを消す）",
    "desc": "オブジェクトから、そのプロパティを消す。",
    "example": "delete user.password;"
  },
  "decorator": {
    "group": "basic",
    "lang": "TS",
    "title": "@ （デコレーター）",
    "desc": "クラスやメソッドの前に付けて、決まった機能を足す印。@ の後ろは関数の名前。",
    "example": "@Injectable()\nclass UserService { … }"
  },
  "privateHash": {
    "group": "basic",
    "lang": "JS",
    "title": "# （本当の private）",
    "desc": "名前の前の # は、クラスの外から絶対に使えないプロパティの印。TypeScript の private より強い制限。",
    "example": "class Counter {\n  #count = 0;\n  up() { this.#count++; }\n}"
  },
  "accessor": {
    "group": "basic",
    "lang": "JS",
    "title": "get / set（プロパティのように使う関数）",
    "desc": "get は読むときに、set は入れるときに動く関数。使う側からは、ふつうのプロパティのように見える。",
    "example": "class User {\n  get fullName() { return `${this.first} ${this.last}`; }\n}\nuser.fullName; // ( ) を付けずに呼べる"
  },
  "generator": {
    "group": "basic",
    "lang": "JS",
    "title": "function* / yield（少しずつ値を返す関数）",
    "desc": "yield のたびに値を 1 つ返して一時停止し、次に頼まれたら続きから動く関数。for … of で順に取り出せる。",
    "example": "function* ids() {\n  yield 1;\n  yield 2;\n}\nfor (const id of ids()) { … } // 1, 2 の順"
  },
  "stringLit": {
    "group": "basic",
    "lang": "JS",
    "title": "\" \" / ' '（文字列）",
    "desc": "\" か ' で囲んだ部分は、ただの文字（文字列）。プログラムとしては動かず、中に書いた名前も変数にはならない。",
    "example": "const path = \"/api/v1/calls\";\nconst name = 'a';",
    "note": "` （バッククォート）で囲むと、${ } で値を埋め込めるテンプレート文字列になる。\" と ' に違いはない。"
  },
  "numLit": {
    "group": "basic",
    "lang": "JS",
    "title": "数",
    "desc": "数の値。_ は桁の区切りで、意味は無い（1_000 は 1000）。0x で始まるのは 16 進数。",
    "example": "const MAX = 1_000;   // 1000\nconst ms = 25 * 1000; // 25 秒をミリ秒で"
  },
  "regex": {
    "group": "basic",
    "lang": "JS",
    "title": "/ … / （正規表現）",
    "desc": "文字の並びのパターン。/ と / の間に書き、後ろの g や i は検索のしかた（g: 全部探す、i: 大文字と小文字を区別しない）。",
    "example": "/^\\d+$/.test(\"123\")      // 数字だけか → true\n\"a-b-c\".replace(/-/g, \"/\") // \"a/b/c\"",
    "note": "割り算の / とは別物。"
  },
  "typePredicate": {
    "group": "basic",
    "lang": "TS",
    "title": "x is 型（型を確かめる関数）",
    "desc": "戻り値の型に書く x is T は、「この関数が true を返したら、x は T 型」という意味。if で使うと、中では x を T 型として扱える。",
    "example": "function isError(x: unknown): x is Error {\n  return x instanceof Error;\n}\nif (isError(e)) e.message; // ここでは e は Error"
  },
  "abstractKw": {
    "group": "basic",
    "lang": "TS",
    "title": "abstract（中身の無いひな形）",
    "desc": "abstract のクラスは直接 new できず、受け継いだクラスで中身を書く。abstract のメソッドは、名前と型だけを決めたもの。",
    "example": "abstract class Shape {\n  abstract area(): number; // 中身は受け継いだ側で書く\n}"
  },
  "declareKw": {
    "group": "basic",
    "lang": "TS",
    "title": "declare（型だけを伝える）",
    "desc": "「これは別の所にある」と TypeScript に型だけを伝える。動くコードは作られない。",
    "example": "declare const VERSION: string;"
  },
  "overrideKw": {
    "group": "basic",
    "lang": "TS",
    "title": "override（親のメソッドを書き換える印）",
    "desc": "親クラスにあるメソッドを、子のクラスで書き換えていることを示す印。親に同じ名前が無ければエラーになる。",
    "example": "class Child extends Parent {\n  override run() { … }\n}"
  },
  "inferKw": {
    "group": "basic",
    "lang": "TS",
    "title": "infer（型の一部を取り出す）",
    "desc": "条件付きの型（A extends B ? C : D）の中で、型の一部に名前を付けて取り出す。",
    "example": "type Inner<T> = T extends Promise<infer U> ? U : T;\n// Inner<Promise<string>> は string"
  },
  "namespaceKw": {
    "group": "basic",
    "lang": "TS",
    "title": "namespace（名前のまとまり）",
    "desc": "関連する名前を 1 つにまとめる古い書き方。今はファイルを分けて import / export を使うのがふつう。",
    "example": "namespace Util {\n  export const id = 1;\n}\nUtil.id;"
  }
};
