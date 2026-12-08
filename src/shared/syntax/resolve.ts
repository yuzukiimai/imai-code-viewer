// 字句と、その文脈（analyze.ts）から、辞書（dictionary.ts）のどの項目の書き方かを決める。
// 構文木は使わない。

import type { Analysis, Frame } from "./analyze.ts";

const BASIC_TYPES = new Set(["number", "string", "boolean", "any", "unknown", "never", "object", "bigint", "symbol"]);
const ACCESS = new Set(["private", "protected", "public"]);
const ARITH = new Set(["+", "-", "*", "/", "%", "**"]);
const COMPOUND = new Set(["+=", "-=", "*=", "/=", "%=", "||=", "&&=", "**="]);
const COMPARE = new Set(["<", ">", "<=", ">="]);

const ROLE_KEY: Partial<Record<NonNullable<Analysis["role"][number]>, string>> = {
  ternary: "ternary", condType: "condType", optional: "optional", typeAnnot: "typeAnnot", objColon: "objColon",
  destrKey: "objDestr", switchColon: "switchCase", defaultParam: "defaultParam", asExpr: "asExpr", asConst: "asConst",
  importAs: "importAs", typeAlias: "typeAlias", nonNull: "nonNull", not: "not", definite: "definite", generic: "generics",
  shorthand: "shorthand", jsxTag: "jsxElement", accessor: "accessor",
};

/** 字句の番号 k（コメントを除いた並び）の書き方。辞書のキーか、無ければ undefined */
export function resolveToken(a: Analysis, k: number): string | undefined {
  const t = a.sig[k];
  if (!t) return undefined;
  const r = a.role[k];
  if (r && ROLE_KEY[r]) return ROLE_KEY[r];
  const prev = a.sig[k - 1];
  const next = a.sig[k + 1];
  const f: Frame | undefined = a.frames[a.frameOf[k] ?? -1];
  const inType = a.inType[k];

  if (t.kind === "number") return "numLit";
  if (t.kind === "regex") return "regex";
  if (t.kind === "private") return "privateHash";

  if (t.kind === "punct") {
    const p = t.text;
    if (t.ctx === "template") return "template";
    if (t.ctx === "jsx") {
      if (p === "{" || p === "}") return "jsxExpr";
      // <> と </> はフラグメント
      if ((p === "<" && next?.text === ">") || (p === ">" && prev?.text === "<") || (p === "</" && next?.text === ">") || (p === ">" && prev?.text === "</")) return "jsxFragment";
      return "jsxElement";
    }
    // カッコは、組の役目で決まるものだけ
    const bf = a.bracketFrame.get(k);
    if (bf !== undefined) {
      const kind = a.frames[bf]!.kind;
      if (kind === "destr-obj") return "objDestr";
      if (kind === "destr-arr") return "arrDestr";
      if (kind === "mapped") return "mapped";
      if (kind === "indexed-access") return "indexedAccess";
      if (kind === "array-type") return "arrayType";
      if (kind === "computed") return "computedProp";
      if (kind === "index") return "elementAccess";
      if (kind === "generic") return "generics";
      return undefined;
    }
    switch (p) {
      case "?.": return "optchain";
      case "??": return "nullish";
      case "??=": return "nullishAssign";
      case "=>": return "arrow";
      case "...": return f?.kind === "params" ? "rest" : f?.kind === "destr-obj" || f?.kind === "destr-arr" ? "restBind" : "spread";
      case "&&": return "andand";
      case "||": return "oror";
      case "===": case "!==": case "==": case "!=": return "strictEq";
      case "|": return inType ? "union" : undefined;
      case "&": return inType ? "intersection" : undefined;
      case "=": return inType ? undefined : "assign";
      case "++": case "--": return "incDec";
      case ".": return "dot";
      case ",": return "comma";
      case ";": return "semicolon";
      case "@": return "decorator";
      case "*":
        if (prev?.text === "function" || next?.text === "(" || prev?.text === "yield") return "generator";
        return inType ? undefined : "arith";
    }
    if (COMPOUND.has(p)) return "compoundAssign";
    if (ARITH.has(p)) return inType ? undefined : "arith";
    if (COMPARE.has(p)) return inType ? undefined : "compare";
    return undefined;
  }

  if (t.kind === "word") {
    if (prev && (prev.text === "." || prev.text === "?.")) return undefined; // プロパティの名前
    // オブジェクトのキー（{ type: 1 } の type）は言葉として読まない
    if (next?.text === ":" && (f?.kind === "object" || f?.kind === "type-literal" || f?.kind === "destr-obj") && (prev?.text === "{" || prev?.text === "," || prev?.text === ";" || t.nl)) return undefined;
    const w = t.text;
    switch (w) {
      case "async": return "asyncFn";
      case "await": return "await";
      case "typeof": return inType ? "typeofType" : "typeofExpr";
      case "keyof": return "keyof";
      case "satisfies": return "satisfies";
      case "const": return prev?.text === "as" ? "asConst" : "constKw";
      case "let": return "constKw";
      case "var": return "varKw";
      case "export": return "export";
      case "default": return f?.kind === "switch" ? "switchCase" : prev?.text === "export" ? "export" : undefined;
      case "import": return "import";
      case "from": return "fromKw";
      case "type": return prev?.text === "import" || prev?.text === "export" || f?.kind === "import-list" ? "import" : undefined;
      case "interface": return "interface";
      case "new": return "new";
      case "class": return "class";
      case "extends": return inType && hasCondTypeAfter(a, k) ? "condType" : "extends";
      case "implements": return "implements";
      case "readonly": return "readonly";
      case "static": return "static";
      case "enum": return "enum";
      case "of": return "forOf";
      case "in": return inType || f?.kind === "mapped" ? "mapped" : f?.kind === "cond" && f.detail === "for" ? "forIn" : "inOp";
      case "instanceof": return "instanceofOp";
      case "try": case "catch": case "finally": return "tryCatch";
      case "throw": return "throw";
      case "function": return "function";
      case "return": return "return";
      case "this": return "thisKw";
      case "super": return "superKw";
      case "if": case "else": return "ifElse";
      case "switch": case "case": return "switchCase";
      case "break": return insideSwitch(a, k) ? "switchCase" : "loop";
      case "for": case "while": case "do": case "continue": return "loop";
      case "null": case "undefined": return "nullUndef";
      case "true": case "false": return "boolLit";
      case "void": return "voidKw";
      case "delete": return "deleteKw";
      case "yield": return "generator";
      case "is": return inType ? "typePredicate" : undefined;
      case "abstract": return "abstractKw";
      case "declare": return "declareKw";
      case "override": return "overrideKw";
      case "infer": return inType ? "inferKw" : undefined;
      case "namespace": case "module": return next?.kind === "word" || next?.kind === "string" ? "namespaceKw" : undefined;
      case "get": case "set": return undefined;
    }
    if (ACCESS.has(w) && (f?.kind === "class" || f?.kind === "params")) return "access";
    if (BASIC_TYPES.has(w) && inType) return "basicType";
    // 分割代入で取り出す名前
    if (f?.kind === "destr-obj" && (prev?.text === "{" || prev?.text === ",")) return "objDestr";
    if (f?.kind === "destr-arr" && (prev?.text === "[" || prev?.text === ",")) return "arrDestr";
  }
  return undefined;
}

/** extends の後に、同じ型の中で ? が続けば、条件付きの型（T extends U ? X : Y） */
function hasCondTypeAfter(a: Analysis, k: number): boolean {
  const fk = a.frameOf[k];
  for (let j = k + 1; j < a.sig.length && j < k + 60; j++) {
    if (a.frameOf[j] !== fk) continue;
    const r = a.role[j];
    if (r === "condType") return true;
    const t = a.sig[j]!;
    if (t.kind === "punct" && [";", ",", ")", "}", "=", ">", "{"].includes(t.text) && a.frameOf[j] === fk) return false;
  }
  return false;
}

function insideSwitch(a: Analysis, k: number): boolean {
  for (let fi = a.frameOf[k] ?? -1; fi >= 0; fi = a.frames[fi]!.parent) {
    const kind = a.frames[fi]!.kind;
    if (kind === "switch") return true;
    if (kind === "body" && ["for", "while", "do", "function", "arrow"].includes(a.frames[fi]!.detail ?? "")) return false;
  }
  return false;
}

// ---- カッコの役目 ----

const COND_TEXT: Record<string, string> = {
  if: "if の条件を囲むカッコ。中が成り立つ（true）ときだけ、後ろの { } の処理が動く",
  while: "while の条件を囲むカッコ。中が成り立つ間、後ろの { } の処理をくり返す",
  for: "for のくり返しの決まりを囲むカッコ（初めにすること; 続ける条件; 1 回ごとにすること、または of・in で取り出すもの）",
  switch: "switch で調べる値を囲むカッコ",
  catch: "catch で受け取るエラーの名前を囲むカッコ",
  with: "with の対象を囲むカッコ（今は使わない書き方）",
};
const BODY_TEXT: Record<string, string> = {
  if: "if の条件が成り立ったときに動く処理",
  else: "else（条件が成り立たなかったとき）に動く処理",
  for: "1 回ごとにくり返す処理",
  while: "条件が成り立つ間、くり返す処理",
  do: "くり返す処理（do … while は、先に 1 回動かしてから条件を見る）",
  try: "try の処理。ここでエラーが起きたら、catch へ移る",
  catch: "catch の処理。try の中でエラーが起きたときに動く",
  finally: "finally の処理。エラーがあっても無くても、最後に必ず動く",
  function: "関数の中身。関数を呼んだときに動く処理",
  arrow: "アロー関数の中身。関数を呼んだときに動く処理。値を返すときは return を書く",
  with: "with の中の処理",
};

const count = (f: Frame) => (f.empty ? 0 : f.commas + 1);

export function bracketRole(f: Frame): string {
  switch (f.kind) {
    case "params": return `関数が受け取る値（引数）を並べるカッコ。受け取る値は ${count(f)} つ`;
    case "call": return `${f.detail ? `関数 ${f.detail}` : "関数"} を呼ぶときに、渡す値（引数）を囲むカッコ。渡す値は ${count(f)} つ`;
    case "group": return "計算の順番をまとめるカッコ。中を先に計算する";
    case "cond": return COND_TEXT[f.detail ?? ""] ?? "条件を囲むカッコ";
    case "type-group": return "型の中のカッコ（関数の型の引数や、型のまとまり）";
    case "body": return BODY_TEXT[f.detail ?? ""] ?? "処理のまとまり";
    case "switch": return "switch の中身。case ごとに、値が合ったときの処理を書く";
    case "block": return "処理のまとまり（ブロック）";
    case "object": return "オブジェクトを作る { }。「名前: 値」の組を並べる";
    case "destr-obj": return "分割代入の { }。オブジェクトから値を取り出す（オブジェクトを作っているのではない）";
    case "import-list": return "import・export する名前を並べる { }";
    case "type-literal": return "型の { }。持つプロパティと、その型を並べる";
    case "class": return "クラスの中身。プロパティとメソッドを並べる";
    case "enum": return "enum の中身。決まった値の並び";
    case "array": return `配列を作る [ ]。値を順に並べる。値は ${count(f)} つ`;
    case "index": return "要素やプロパティを読む [ ]（list[0]・obj[\"key\"] など）";
    case "computed": return "プロパティの名前を、計算して決める [ ]";
    case "destr-arr": return "分割代入の [ ]。配列の中身を前から順に取り出す（配列を作っているのではない）";
    case "array-type": return "配列の型の [ ]（string[] は文字列の配列）";
    case "indexed-access": return "型の中の、あるプロパティの型を取り出す [ ]";
    case "tuple": return "タプル型の [ ]。決まった数の値の型を、順に並べる";
    case "mapped": return "マップ型の { }。キーを 1 つずつ取り出して、新しい型を作る";
    case "generic": return "型を渡す < >（ジェネリクス）";
    case "template": return "テンプレート文字列に値を埋め込む ${ }";
    case "jsx-expr": return "JSX の中に JavaScript の式を書く { }";
  }
}
