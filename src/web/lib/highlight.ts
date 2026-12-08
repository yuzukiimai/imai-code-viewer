// 色付け（シンタックスハイライト）。
// 正規表現で字句に分け、種類ごとに class を付ける。
//   k=キーワード s=文字列 c=コメント n=数値・リテラル f=関数 t=型 g=タグ p=プロパティ・キー v=変数 h=見出し b=太字
// 言語を足すときは KW・RULES・LANG に足す。
import { esc } from "./html.ts";

type Rule = [kind: string, source: string];

const words = (s: string) => new Set(s.split(" "));
const KW: Record<string, Set<string>> = {
  js: words("abstract as async await break case catch class const continue debugger declare default delete do else enum export extends finally for from function get if implements import in infer instanceof interface keyof let namespace new of private protected public readonly return satisfies set static super switch this throw try type typeof var void while yield"),
  py: words("and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return self try while with yield"),
  sh: words("if then else elif fi for while until do done case esac in function return local export set exit echo cd source readonly shift trap"),
  sql: words("select from where insert into values update set delete create table alter add drop index primary key foreign references not null default unique on and or as join left right inner outer order by group having limit offset returning constraint if exists cascade begin commit text integer bigint boolean timestamp with time zone uuid jsonb serial varchar enum type"),
  docker: words("FROM RUN COPY ADD ENV ARG WORKDIR CMD ENTRYPOINT EXPOSE USER LABEL VOLUME AS HEALTHCHECK SHELL"),
  go: words("break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var"),
  rs: words("as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while"),
  java: words("abstract assert break case catch class const continue default do else enum extends final finally for if implements import instanceof interface new package private protected public return static super switch this throw throws try void volatile while var val fun object when"),
};
const LIT = words("true false null undefined None True False NaN Infinity nil");
const STR: Rule[] = [["s", `"(?:\\\\.|[^"\\\\\\n])*"`], ["s", `'(?:\\\\.|[^'\\\\\\n])*'`]];
const NUM: Rule = ["n", `\\b\\d[\\d_]*(?:\\.\\d+)?\\b`];
const ID: Rule = ["id", `[A-Za-z_$][\\w$]*`];
const C_COMMENTS: Rule[] = [["c", `\\/\\*[\\s\\S]*?\\*\\/`], ["c", `\\/\\/[^\\n]*`]];
const RULES: Record<string, Rule[]> = {
  js: [...C_COMMENTS, ["s", "`(?:\\\\[\\s\\S]|[^`\\\\])*`"], ...STR, ["g", `<\\/?[A-Za-z][\\w.:-]*`], NUM, ID],
  json: [["c", `\\/\\/[^\\n]*`], ["key", `"(?:\\\\.|[^"\\\\\\n])*"(?=\\s*:)`], ...STR, NUM, ID],
  yaml: [["c", `(?<=^|\\s)#[^\\n]*`], ["p", `(?<=^[ \\t-]*)[\\w.\\/-]+(?=:(?:\\s|$))`], ...STR, NUM, ID],
  sh: [["c", `(?<=^|\\s)#[^\\n]*`], ...STR, ["v", `\\$\\{[^}\\n]*\\}|\\$[\\w@#?*!-]`], NUM, ID],
  py: [["c", `#[^\\n]*`], ["s", `"""[\\s\\S]*?"""|'''[\\s\\S]*?'''`], ...STR, NUM, ID],
  sql: [["c", `--[^\\n]*`], ["c", `\\/\\*[\\s\\S]*?\\*\\/`], ...STR, NUM, ID],
  docker: [["c", `^\\s*#[^\\n]*`], ...STR, ["v", `\\$\\{[^}\\n]*\\}|\\$\\w+`], NUM, ID],
  css: [["c", `\\/\\*[\\s\\S]*?\\*\\/`], ...STR, ["p", `[\\w-]+(?=\\s*:[^{}]*;)`], ["t", `[.#][\\w-]+`], NUM],
  md: [["c", "^```[^\\n]*$"], ["h", `^#{1,6} [^\\n]*`], ["s", "`[^`\\n]+`"], ["b", `\\*\\*[^*\\n]+\\*\\*`], ["f", `\\[[^\\]\\n]+\\]\\([^)\\n]+\\)`], ["k", `^\\s*(?:[-*]|\\d+\\.)(?=\\s)`]],
  go: [...C_COMMENTS, ["s", "`[^`]*`"], ...STR, NUM, ID],
  rs: [...C_COMMENTS, ...STR, NUM, ID],
  java: [...C_COMMENTS, ...STR, NUM, ID],
};
const LANG: Record<string, string> = {
  ts: "js", tsx: "js", js: "js", mjs: "js", cjs: "js", jsx: "js", mts: "js", cts: "js", vue: "js", svelte: "js", html: "js",
  json: "json", jsonc: "json", yaml: "yaml", yml: "yaml", toml: "yaml",
  sh: "sh", bash: "sh", zsh: "sh", py: "py", sql: "sql", css: "css", scss: "css", md: "md",
  go: "go", rs: "rs", java: "java", kt: "java", kts: "java", scala: "java", c: "rs", h: "rs", cpp: "rs", cs: "java", swift: "rs",
};

export function langOf(path: string): string | undefined {
  const name = path.split("/").at(-1) ?? "";
  if (name === "Dockerfile" || name.endsWith(".Dockerfile")) return "docker";
  if (/^\.?(gitignore|dockerignore|env\.example|bashrc|zshrc)$/.test(name) || /^pre-(commit|push)$/.test(name)) return "sh";
  return LANG[name.split(".").at(-1)?.toLowerCase() ?? ""];
}

const compiled = new Map<string, RegExp>();

function classify(lang: string, kind: string, tok: string, text: string, end: number): string {
  if (kind === "key") return "p";
  if (kind !== "id") return kind;
  const kw = KW[lang];
  if (kw && (kw.has(tok) || (lang === "sql" && kw.has(tok.toLowerCase())))) return "k";
  if (LIT.has(tok)) return "n";
  if (/^\s*\(/.test(text.slice(end, end + 40))) return "f";
  // 大文字で始まる名前を型の色にするのは JS・TS だけ（ほかの言語では、定数などにも使うため）
  if (lang === "js" && /^[A-Z]/.test(tok)) return "t";
  return "";
}

/** 1 行ずつの HTML の配列を返す。複数行にまたがるコメントや文字列も、行ごとに span を閉じて分ける */
export function highlight(text: string, path: string): string[] {
  const lang = langOf(path);
  const out = [""];
  const push = (cls: string, s: string) => {
    s.split("\n").forEach((piece, i) => {
      if (i) out.push("");
      if (piece) out[out.length - 1] += cls ? `<span class="hl-${cls}">${esc(piece)}</span>` : esc(piece);
    });
  };
  const rules = lang ? RULES[lang] : undefined;
  if (!lang || !rules) {
    push("", text);
    return out;
  }
  let re = compiled.get(lang);
  if (!re) {
    re = new RegExp(rules.map(([, src]) => `(${src})`).join("|"), "gm");
    compiled.set(lang, re);
  }
  re.lastIndex = 0;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m[0] === "") {
      re.lastIndex++;
      continue;
    }
    const idx = m.slice(1).findIndex((g) => g !== undefined);
    push("", text.slice(last, m.index));
    push(classify(lang, rules[idx]![0], m[0], text, re.lastIndex), m[0]);
    last = re.lastIndex;
  }
  push("", text.slice(last));
  return out;
}
