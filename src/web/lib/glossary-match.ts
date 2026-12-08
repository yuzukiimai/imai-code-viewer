// 用語集の用語（と別の言い方）が、行のどこにあるかを探す。コードの上のホバーに、用語の説明を出すために使う。
// 決まり: 長い言い方から先に当てる。英字の言い方は単語の区切りで（大文字小文字は問わない）、日本語などは文字列の一致で探す。1 文字の言い方は使わない。
import type { GlossaryEntry } from "../../shared/types.ts";

type Rule = { entry: GlossaryEntry; re: RegExp; len: number };

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type GlossaryMatcher = (lineText: string, offset: number) => GlossaryEntry | null;

export function glossaryMatcher(entries: GlossaryEntry[]): GlossaryMatcher {
  const rules: Rule[] = [];
  for (const entry of entries) {
    for (const w of new Set([entry.term, ...entry.aliases].map((x) => x.trim()))) {
      if (w.length < 2) continue;
      const re = /^[\w$ -]+$/.test(w) ? new RegExp(`(?<![\\w$])${escapeRe(w)}(?![\\w$])`, "gi") : new RegExp(escapeRe(w), "g");
      rules.push({ entry, re, len: w.length });
    }
  }
  rules.sort((a, b) => b.len - a.len);
  return (lineText, offset) => {
    if (!rules.length) return null;
    for (const { entry, re } of rules) {
      re.lastIndex = 0;
      for (const m of lineText.matchAll(re)) if (offset >= m.index && offset < m.index + m[0].length) return entry;
    }
    return null;
  };
}
