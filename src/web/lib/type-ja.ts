// TypeScript の型の書き方を、日本語に言い換える。
// 例: Promise<X> →「あとで「X」が届く入れ物」、string[] →「「文字列」の配列」
// 言語サーバーのホバー（```typescript のかたまり）から、何か・受け取るもの・返すもの・中身の型を取り出す explainHover もここに置く。

/** 一番外の区切り（< > ( ) { } [ ] の中は区切らない）で分ける。=> の > は閉じカッコにしない */
export function splitTop(s: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  let quote = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quote) {
      cur += c;
      if (c === quote && s[i - 1] !== "\\") quote = "";
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if ("<({[".includes(c)) depth++;
    else if (")}]".includes(c) || (c === ">" && s[i - 1] !== "=")) depth--;
    if (depth === 0 && s.startsWith(sep, i)) {
      out.push(cur);
      cur = "";
      i += sep.length - 1;
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter((x) => x !== "");
}

const BASIC: Record<string, string> = {
  string: "文字列",
  number: "数",
  boolean: "真偽（true か false）",
  bigint: "大きな整数",
  void: "何も返さない",
  undefined: "無い（undefined）",
  null: "無い（null）",
  any: "何でも（型が決まっていない）",
  unknown: "まだ分からない値（使う前に確かめる）",
  never: "あり得ない値（関数の戻り値なら、最後まで戻ってこない。エラーで止まるなど）",
  Date: "日時",
  object: "オブジェクト",
  true: "true",
  false: "false",
  Response: "HTTP のレスポンス",
  Error: "エラー",
  RegExp: "正規表現",
};

const names = (s: string) =>
  s
    .replace(/["']/g, "")
    .split("|")
    .map((x) => x.trim())
    .join("・");

/** 外側のカッコ (T) を外す（中が 1 つのまとまりのときだけ） */
function unwrap(s: string): string {
  while (s.startsWith("(") && s.endsWith(")") && closeOf(s, 0) === s.length - 1) s = s.slice(1, -1).trim();
  return s;
}

export function typeJa(raw: string, depth = 0): string {
  const s = unwrap(raw.trim().replace(/\s+/g, " "));
  if (depth > 3) return `「${s}」`;
  if (BASIC[s]) return BASIC[s];
  const u = splitTop(s, "|");
  if (u.length > 1) {
    const none: string[] = u.filter((x) => x === "undefined" || x === "null");
    const rest = u.filter((x) => !none.includes(x));
    const tail = none.length ? "、または 無い（undefined / null）" : "";
    if (!rest.length) return "無い（undefined / null）";
    if (rest.every((x) => /^["'`].*["'`]$/.test(x))) return `次の値のどれか: ${rest.join("・")}${tail}`;
    return rest.map((x) => typeJa(x, depth + 1)).join("、または ") + tail;
  }
  let m: RegExpMatchArray | null;
  if (/^Promise<void>$/.test(s)) return "終わるのを待てる入れ物（Promise。結果の値は無い。await で終わるまで待つ）";
  if ((m = s.match(/^Promise<(.+)>$/))) return `あとで「${typeJa(m[1]!, depth + 1)}」が届く入れ物（Promise。await で中身を取り出す）`;
  if ((m = s.match(/^(?:readonly\s+)?(.+)\[\]$/)) && splitTop(m[1]!, "|").length === 1 && !/^\(.*\)$/.test(m[1]!) && !/=>/.test(m[1]!)) return `「${typeJa(m[1]!, depth + 1)}」の配列`;
  if ((m = s.match(/^(?:Readonly)?Array<(.+)>$/))) return `「${typeJa(m[1]!, depth + 1)}」の配列`;
  if ((m = s.match(/^Pick<([\w.]+),\s*(.+)>$/))) return `${m[1]} のうち、${names(m[2]!)} だけを持つ型`;
  if ((m = s.match(/^Omit<([\w.]+),\s*(.+)>$/))) return `${m[1]} から、${names(m[2]!)} を除いた型`;
  if ((m = s.match(/^Partial<(.+)>$/))) return `${typeJa(m[1]!, depth + 1)} のプロパティを、全部省略できるようにした型`;
  if ((m = s.match(/^Required<(.+)>$/))) return `${typeJa(m[1]!, depth + 1)} のプロパティを、全部必須にした型`;
  if ((m = s.match(/^Readonly<(.+)>$/))) return `${typeJa(m[1]!, depth + 1)} を、書き換えられないようにした型`;
  if ((m = s.match(/^Record<(.+)>$/))) {
    const [k, v] = splitTop(m[1]!, ",");
    return `${typeJa(k ?? "", depth + 1)} をキーに、${typeJa(v ?? "", depth + 1)} を値にしたオブジェクト`;
  }
  if ((m = s.match(/^(?:Readonly)?Map<(.+)>$/))) {
    const [k, v] = splitTop(m[1]!, ",");
    return `${typeJa(k ?? "", depth + 1)} から ${typeJa(v ?? "", depth + 1)} を引ける Map（辞書）`;
  }
  if ((m = s.match(/^(?:Readonly)?Set<(.+)>$/))) return `${typeJa(m[1]!, depth + 1)} の集まり（Set。重複なし）`;
  if ((m = s.match(/^ReturnType<typeof (\w+)>$/))) return `関数 ${m[1]} が返すものの型`;
  if ((m = s.match(/^z\.infer<typeof (\w+)>$/))) return `Zod のスキーマ ${m[1]} から作った型`;
  if ((m = s.match(/^\(typeof (\w+)\)\[number\]$/))) return `${m[1]} の要素のどれか`;
  if ((m = s.match(/^typeof (\w+)$/))) return `${m[1]} と同じ型`;
  if (/^(?:<[^>]*>\s*)?\(.*\)\s*=>/.test(s)) {
    const { params, returns } = splitArrow(s);
    return `関数（${params.length ? `${params.map((p) => p.name).join("・")} を受け取り、` : "何も受け取らず、"}${typeJa(returns, depth + 1)} を返す）`;
  }
  if (/^\[.*\]$/.test(s)) {
    const parts = splitTop(s.slice(1, -1), ",");
    return `${parts.length} つ組（${parts.map((x) => typeJa(x, depth + 1)).join("、")}）`;
  }
  if (/^\{\s*(readonly\s+)?\[\w+ in /.test(s)) return "マップ型（キーを 1 つずつ取り出して、新しいオブジェクトの型を作る）";
  if (s.startsWith("{")) return "オブジェクト（いくつかのプロパティをまとめたもの）";
  if (/^["'`].*["'`]$/.test(s)) return `文字列 ${s}（この値だけ）`;
  if (/^-?\d+(\.\d+)?$/.test(s)) return `数 ${s}（この値だけ）`;
  // T や TResult のような名前は、型の引数（使う側が < > で決める型）であることが多い
  if (/^T([A-Z]\w*)?$|^[A-Z]$/.test(s)) return `${s}（型の引数。使う側が < > で決める型）`;
  if (/^[A-Z][\w.]*(<.*>)?$/.test(s)) return `${s} 型`;
  return s;
}

export type Param = { name: string; type: string; optional: boolean; rest: boolean };

/** (a: T, b?: U) の中身を、引数の並びにする */
export function parseParams(inner: string): Param[] {
  return splitTop(inner, ",").map((p) => {
    const rest = p.startsWith("...");
    const body = rest ? p.slice(3) : p;
    const [name = "", ...type] = splitTop(body, ":");
    const optional = name.endsWith("?");
    return { name: optional ? name.slice(0, -1).trim() : name, type: type.join(":").trim() || "any", optional, rest };
  });
}

/** 対応する閉じカッコの位置（s[at] は開きカッコ） */
function closeOf(s: string, at: number): number {
  let d = 0;
  for (let i = at; i < s.length; i++) {
    const c = s[i]!;
    if ("<({[".includes(c)) d++;
    else if (")}]".includes(c) || (c === ">" && s[i - 1] !== "=")) d--;
    if (d === 0) return i;
  }
  return s.length - 1;
}

/** (params) => ret を分ける（先頭の <T> は飛ばす） */
function splitArrow(s: string): { params: Param[]; returns: string } {
  let i = 0;
  if (s.startsWith("<")) i = closeOf(s, 0) + 1;
  while (s[i] === " ") i++;
  const close = closeOf(s, i);
  const returns = s
    .slice(close + 1)
    .replace(/^\s*=>\s*/, "")
    .trim();
  return { params: parseParams(s.slice(i + 1, close)), returns };
}

export type HoverExplain = {
  /** 何か（関数・メソッド・定数・変数・プロパティ・引数・型） */
  kind: string;
  name: string;
  params?: Param[];
  returns?: string;
  /** 値の型（関数でないとき）・型の別名の中身 */
  type?: string;
  /** 呼び方がいくつもある（オーバーロード）とき、その数 */
  overloads?: number;
};

const LABEL: Record<string, string> = {
  property: "プロパティ",
  method: "メソッド",
  parameter: "引数",
  "local var": "変数",
  "local function": "関数",
  function: "関数",
  const: "定数",
  let: "変数",
  var: "変数",
  getter: "ゲッター",
  setter: "セッター",
  "enum member": "列挙の値",
};

/** 言語サーバーのホバーの ```typescript のかたまりを読み、何か・引数・戻り値・型を取り出す。読めなければ null */
export function explainHover(markdown: string): HoverExplain | null {
  const m = /```(?:typescript|ts|tsx|javascript|js)\n([\s\S]*?)\n```/.exec(markdown);
  if (!m) return null;
  let s = m[1]!.trim();
  let kind = "";
  let overloads: number | undefined;
  const over = /\s*\(\+(\d+) overloads?\)$/.exec(s);
  if (over) {
    overloads = Number(over[1]) + 1;
    s = s.slice(0, over.index);
  }
  // (alias) (property) (method) などの印
  for (let p: RegExpExecArray | null; (p = /^\(([\w ]+)\)\s*/.exec(s)); ) {
    if (p[1] !== "alias") kind = LABEL[p[1]!] ?? kind;
    s = s.slice(p[0].length);
  }
  const kw = /^(?:export\s+)?(?:declare\s+)?(function|const|let|var|type|class|interface|enum|module|namespace)\s+/.exec(s);
  if (kw) {
    if (["class", "interface", "enum", "module", "namespace"].includes(kw[1]!)) return null;
    kind ||= LABEL[kw[1]!] ?? "型";
    if (kw[1] === "type") kind = "型";
    s = s.slice(kw[0].length);
  }
  // 名前（Class.method のような形も）と、関数の型の引数 <T>
  let name = "";
  for (;;) {
    const id = /^[\w$#]+/.exec(s);
    if (!id) return null;
    name = id[0];
    s = s.slice(id[0].length);
    // Array<string>.map のような、型の引数の付いた入れ物の名前は飛ばす
    if (s.startsWith("<")) {
      const end = closeOf(s, 0) + 1;
      if (s[end] !== ".") {
        s = s.slice(end);
        break;
      }
      s = s.slice(end);
    }
    if (!s.startsWith(".")) break;
    s = s.slice(1);
  }
  if (kind === "型") {
    const eq = /^\s*=\s*/.exec(s);
    return eq ? { kind, name, type: s.slice(eq[0].length).trim() } : null;
  }
  if (s.startsWith("(")) {
    const close = closeOf(s, 0);
    const returns = s
      .slice(close + 1)
      .replace(/^\s*:\s*/, "")
      .trim();
    return { kind: kind && kind !== "定数" && kind !== "変数" ? kind : "関数", name, params: parseParams(s.slice(1, close)), returns: returns || "void", ...(overloads ? { overloads } : {}) };
  }
  const colon = /^\??\s*:\s*/.exec(s);
  if (!colon) return null;
  const type = s.slice(colon[0].length).trim();
  if (/^(?:<[^>]*>\s*)?\(.*\)\s*=>/s.test(type)) {
    const { params, returns } = splitArrow(type);
    return { kind: kind === "定数" || kind === "変数" || !kind ? "関数" : kind, name, params, returns };
  }
  return { kind: kind || "値", name, type };
}
