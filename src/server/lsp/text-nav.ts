// 言語サーバーが無い言語での代わり。文字の検索で、定義らしい行・使っている行・名前の一覧を探す。
// 正確ではないので、画面には「文字の検索で探した」と出す。
import { buildMatcher } from "../../shared/search-matcher.ts";
import type { NavLocation, SymbolHit } from "../../shared/types.ts";
import type { FileSource } from "../files/file-source.ts";

const MAX_REFS = 500;
const DECL_WORDS = "function|class|interface|type|enum|const|let|var|def|func|struct|fn|trait|module|object|record";

/** 行の col（1 から）にある名前。無ければ "" */
export function wordAt(line: string, col: number): string {
  const isWord = (ch: string | undefined) => !!ch && /[\p{L}\p{N}_$]/u.test(ch);
  let s = col - 1;
  let e = col - 1;
  if (!isWord(line[s]) && isWord(line[s - 1])) s = e = s - 1;
  if (!isWord(line[s])) return "";
  while (isWord(line[s - 1])) s--;
  while (isWord(line[e + 1])) e++;
  return line.slice(s, e + 1);
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function eachLine(files: FileSource, paths: string[], fn: (path: string, line: string, n: number) => boolean | void) {
  for (const path of paths) {
    const r = files.read(path);
    if (!("text" in r)) continue;
    const lines = r.text.split("\n");
    for (let i = 0; i < lines.length; i++) if (fn(path, lines[i]!, i + 1) === false) return;
  }
}

const loc = (path: string, line: string, n: number, col: number): NavLocation => ({
  path,
  inProject: true,
  line: n,
  col: col + 1,
  endLine: n,
  text: line.trim().slice(0, 200),
});

export function textDefinitions(files: FileSource, word: string): NavLocation[] {
  const re = new RegExp(`\\b(?:${DECL_WORDS})\\s+(?:\\([^)]*\\)\\s*)?\\*?(${esc(word)})\\b`, "u");
  const out: NavLocation[] = [];
  eachLine(files, files.list(), (path, line, n) => {
    const m = re.exec(line);
    if (m) out.push(loc(path, line, n, line.indexOf(m[1]!, m.index)));
    return out.length < 50;
  });
  return out;
}

export function textReferences(files: FileSource, word: string): NavLocation[] {
  const re = buildMatcher({ q: word, wholeWord: true, caseSensitive: true });
  const out: NavLocation[] = [];
  eachLine(files, files.list(), (path, line, n) => {
    re.lastIndex = 0;
    const m = re.exec(line);
    if (m) out.push(loc(path, line, n, m.index));
    return out.length < MAX_REFS;
  });
  return out;
}

const SYMBOL_RE = new RegExp(`^(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?(?:pub\\s+)?(${DECL_WORDS})\\s+(?:\\([^)]*\\)\\s*)?([\\p{L}_$][\\p{L}\\p{N}_$]*)`, "u");
const KIND: Record<string, string> = {
  function: "関数", def: "関数", func: "関数", fn: "関数", class: "クラス", interface: "interface", type: "型", enum: "enum",
  const: "定数", let: "変数", var: "変数", struct: "構造体", trait: "trait", module: "モジュール", object: "オブジェクト", record: "レコード",
};

/** 名前の一覧を作る。字下げの無い行の宣言だけを拾う（関数の中の変数を出さないため） */
export function textSymbols(files: FileSource, paths: string[]): SymbolHit[] {
  const out: SymbolHit[] = [];
  eachLine(files, paths, (path, line, n) => {
    const m = SYMBOL_RE.exec(line);
    if (m) out.push({ name: m[2]!, kind: KIND[m[1]!] ?? m[1]!, path, line: n, col: line.indexOf(m[2]!, m[1]!.length) + 1 });
  });
  return out;
}
