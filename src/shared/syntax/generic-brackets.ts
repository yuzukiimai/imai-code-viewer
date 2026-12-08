// JS・TS 以外の言語のカッコの組。文字列とコメントを飛ばして ( ) [ ] { } を数えるだけで、役目は出さない。
// Markdown など、カッコを数えても意味の無いものは対象外。

type Family = { line: string[]; block?: [string, string]; triple?: boolean; backtick?: boolean };

const HASH: Family = { line: ["#"] };
const C_LIKE: Family = { line: ["//"], block: ["/*", "*/"] };
const FAMILIES: Record<string, Family> = {
  py: { line: ["#"], triple: true }, sh: HASH, bash: HASH, zsh: HASH, yaml: HASH, yml: HASH, toml: HASH, rb: HASH, r: HASH, pl: HASH, conf: HASH,
  go: { ...C_LIKE, backtick: true }, rs: C_LIKE, java: C_LIKE, c: C_LIKE, h: C_LIKE, cpp: C_LIKE, hpp: C_LIKE, cs: C_LIKE, kt: C_LIKE,
  swift: C_LIKE, scala: C_LIKE, dart: C_LIKE, php: { line: ["//", "#"], block: ["/*", "*/"] }, css: { line: [], block: ["/*", "*/"] },
  scss: C_LIKE, less: C_LIKE, json: C_LIKE, jsonc: C_LIKE, tf: { line: ["#", "//"], block: ["/*", "*/"] }, proto: C_LIKE, gradle: C_LIKE,
  sql: { line: ["--"], block: ["/*", "*/"] }, lua: { line: ["--"] }, html: { line: [], block: ["<!--", "-->"] }, xml: { line: [], block: ["<!--", "-->"] },
  vue: { line: ["//"], block: ["/*", "*/"] }, svelte: { line: ["//"], block: ["/*", "*/"] },
};
const BY_NAME: Record<string, Family> = { Dockerfile: HASH, Makefile: HASH, Containerfile: HASH };

export function familyOf(path: string): Family | null {
  const name = path.split("/").pop() ?? "";
  if (BY_NAME[name] || /^Dockerfile\./.test(name)) return BY_NAME[name] ?? HASH;
  const ext = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? "";
  return FAMILIES[ext] ?? null;
}

export type SimplePair = { open: number; close: number };

const OPEN: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
const WORD = /[\p{L}\p{N}_]/u;

export function genericPairs(text: string, fam: Family): SimplePair[] {
  const pairs: SimplePair[] = [];
  const stack: { ch: string; at: number }[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (fam.line.some((m) => text.startsWith(m, i))) {
      const e = text.indexOf("\n", i);
      i = e < 0 ? text.length : e;
      continue;
    }
    if (fam.block && text.startsWith(fam.block[0], i)) {
      const e = text.indexOf(fam.block[1], i + fam.block[0].length);
      i = e < 0 ? text.length : e + fam.block[1].length;
      continue;
    }
    // 文字列。' は前が単語の文字なら（don't など）文字列の始まりとは見なさない
    if ((c === '"' || c === "'" || (c === "`" && fam.backtick)) && !(c === "'" && WORD.test(text[i - 1] ?? ""))) {
      if (fam.triple && text.startsWith(c.repeat(3), i)) {
        const e = text.indexOf(c.repeat(3), i + 3);
        i = e < 0 ? text.length : e + 3;
        continue;
      }
      i++;
      while (i < text.length && text[i] !== c && (c === "`" || text[i] !== "\n")) i += text[i] === "\\" && c !== "`" ? 2 : 1;
      i++;
      continue;
    }
    if (OPEN[c]) stack.push({ ch: c, at: i });
    else if (c === ")" || c === "]" || c === "}") {
      let at = stack.length - 1;
      while (at >= 0 && OPEN[stack[at]!.ch] !== c) at--;
      if (at >= 0) {
        pairs.push({ open: stack[at]!.at, close: i });
        stack.length = at;
      }
    }
    i++;
  }
  return pairs.sort((a, b) => a.open - b.open);
}
