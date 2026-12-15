// TypeScript を JavaScript にする（AI は使わない）。
// 1. まず Node の stripTypeScriptTypes で型を消す。型を空白に置き換えるだけなので、空いている行・コメント・字下げが元のまま残る。
//    残った空白と、型だけだった行は tidyStripped で片付ける
// 2. Node が扱えない書き方（enum・namespace・コンストラクタ引数のプロパティ・<T>x）と .tsx は、アプリに入っている tsc で変換する。
//    こちらは書き直した形になる（空いている行が消え、字下げが 4 文字になる）
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire, stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

export type TsToJs = { code: string; via: "node" | "tsc" };

/** tsc を待つ長さ */
const TSC_TIMEOUT_MS = 30_000;

/**
 * stripTypeScriptTypes の結果を読みやすくする。消した型の跡の空白を詰め、型だけだった行を消す。
 * 元と同じ長さの行（型を同じ数の空白に置き換えた行）だけを直す。長さが違う行は、後ろの空白を消すだけ
 */
export function tidyStripped(orig: string, stripped: string): string {
  const o = orig.split("\n");
  const s = stripped.split("\n");
  const out: string[] = [];
  s.forEach((line, i) => {
    const before = o[i] ?? "";
    if (!line.trim()) {
      // 元から空いている行は残す。型だけだった行は消す
      if (!before.trim()) out.push("");
      return;
    }
    out.push(before.length === line.length ? tidyLine(before, line) : line.trimEnd());
  });
  // 空いている行が続くところは 1 行に、先頭と最後の空いている行は消す
  const text = out.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\n+/, "");
  return `${text.trimEnd()}\n`;
}

/** 1 行の中で、消えた文字（元は空白でなく、今は空白）のまとまりと、その前後の空白を詰める */
function tidyLine(orig: string, line: string): string {
  const n = line.length;
  const removed = Array.from({ length: n }, (_, i) => line[i] === " " && orig[i] !== " " && orig[i] !== "\t");
  const isWs = (i: number) => !removed[i] && /\s/.test(line[i]!);
  // 消えた文字の間にある空白も、消えたものとする（": Array<string>" の中の空白など）
  for (let i = 0; i < n; i++) {
    if (!removed[i]) continue;
    let j = i + 1;
    while (j < n && isWs(j)) j++;
    if (j < n && j > i + 1 && removed[j]) for (let k = i + 1; k < j; k++) removed[k] = true;
  }
  const drop = [...removed];
  for (let i = 0; i < n; ) {
    if (!removed[i]) {
      i++;
      continue;
    }
    let end = i;
    while (end < n && removed[end]) end++;
    // まとまりの前後の空白
    let b = i;
    while (b > 0 && isWs(b - 1)) b--;
    let a = end;
    while (a < n && isWs(a)) a++;
    const hasBefore = b < i && b > 0; // 行の頭の字下げは数えない
    const hasAfter = a > end;
    const next = line[a];
    if (hasBefore && hasAfter) for (let k = end; k < a; k++) drop[k] = true; // "export abstract class" → "export class"
    else if (hasBefore && (next === undefined || /[),;\]}>]/.test(next))) for (let k = b; k < i; k++) drop[k] = true; // "1 as number)" → "1)"
    else if (hasAfter && (b === 0 || (b === i && /[([{]/.test(line[i - 1] ?? "")))) for (let k = end; k < a; k++) drop[k] = true; // 行の頭の "private a" → "a"、"(this: K, x" → "(x"
    i = end;
  }
  let res = "";
  for (let i = 0; i < n; i++) if (!drop[i]) res += line[i];
  return res.trimEnd();
}

/** Node の型を消す機能。実験中の機能という知らせ（ExperimentalWarning）は出さない */
function nodeStrip(text: string): string {
  const warn = process.emitWarning;
  process.emitWarning = (() => {}) as typeof process.emitWarning;
  try {
    return stripTypeScriptTypes(text);
  } finally {
    process.emitWarning = warn;
  }
}

/** アプリに入っている tsc で、1 つのファイルを変換する（型は確かめない。tsconfig は読まない） */
function viaTsc(path: string, text: string): Promise<string> {
  const pkg = createRequire(import.meta.url).resolve("typescript/package.json");
  const tsc = join(dirname(pkg), "bin", "tsc");
  const dir = mkdtempSync(join(tmpdir(), "icv-tsc-"));
  const input = join(dir, "in", basename(path));
  const outDir = join(dir, "out");
  mkdirSync(join(dir, "in"));
  writeFileSync(input, text);
  const args = [
    tsc, "--ignoreConfig", "--noCheck", "--noResolve", "--isolatedModules", "--verbatimModuleSyntax",
    "--target", "esnext", "--module", "preserve", "--jsx", "preserve",
    "--rootDir", join(dir, "in"), "--outDir", outDir, input,
  ];
  return new Promise<string>((resolve, reject) => {
    execFile(process.execPath, args, { timeout: TSC_TIMEOUT_MS }, (err, stdout) => {
      try {
        // 型は確かめないので、出てくる誤りは書き方の誤りだけ。誤りがあると壊れたコードを書くので、使わない
        const files = readdirSafe(outDir);
        if (!/error TS/.test(stdout) && files.length) return resolve(readFileSync(join(outDir, files[0]!), "utf8"));
        reject(new Error(`変換できませんでした: ${(stdout || err?.message || "").replace(/\S*\/in\//g, "").trim().slice(0, 500)}`));
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });
}

function readdirSafe(p: string): string[] {
  try {
    return readdirSync(p);
  } catch {
    return [];
  }
}

export async function tsToJs(path: string, text: string): Promise<TsToJs> {
  if (!/\.tsx$/i.test(path)) {
    try {
      return { code: tidyStripped(text, nodeStrip(text)), via: "node" };
    } catch {
      // Node が扱えない書き方。tsc に任せる
    }
  }
  let code = await viaTsc(path, text);
  // tsc は "use strict" を足すことがある（消す設定は TypeScript 7 で無くなった）。元に無ければ消す
  if (!/^\s*["']use strict["']/.test(text)) code = code.replace(/^"use strict";\n/, "");
  return { code, via: "tsc" };
}
