// Markdown を、かたまり（ブロック）に分ける。どのブロックも、元の文書の何行目から何行目かを持つ。
// 行の番号を持たせるのは、プレビューから元の行に質問できるようにするため。
// 対応: 見出し・段落・コードブロック・箇条書き/番号付き（入れ子、チェックボックス）・表・引用・区切り線。
// GitHub の Markdown のすべてには対応しない（HTML のタグはただの文字として出す）。

export type Align = "" | "left" | "center" | "right";

export type ListItem = { start: number; end: number; checked: boolean | null; children: Block[] };

export type Block =
  | { type: "heading"; start: number; end: number; level: number; text: string }
  | { type: "para"; start: number; end: number; text: string }
  | { type: "code"; start: number; end: number; lang: string; code: string }
  | { type: "list"; start: number; end: number; ordered: boolean; startNumber: number; items: ListItem[] }
  | { type: "table"; start: number; end: number; head: string[]; align: Align[]; rows: string[][] }
  | { type: "quote"; start: number; end: number; children: Block[] }
  | { type: "hr"; start: number; end: number };

/** 1 行と、その行の番号（1 から） */
type Line = { t: string; n: number };

const FENCE = /^(\s*)(`{3,}|~{3,})\s*([^\s`]*)/;
const HEADING = /^ {0,3}(#{1,6})(?:\s+(.*?))?\s*#*\s*$/;
const HR = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^ {0,3}>\s?/;
const LIST = /^( *)([-*+]|\d{1,9}[.)])(\s+|$)(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

const isBlank = (s: string) => !s.trim();

function splitRow(s: string): string[] {
  let t = s.trim();
  if (t.startsWith("|")) t = t.slice(1);
  if (t.endsWith("|") && !t.endsWith("\\|")) t = t.slice(0, -1);
  // \| は区切りではなく文字の |
  return t.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
}

function startsBlock(lines: Line[], i: number): boolean {
  const t = lines[i]!.t;
  if (FENCE.test(t) || HEADING.test(t) || HR.test(t) || QUOTE.test(t)) return true;
  const m = t.match(LIST);
  // 段落の途中の「2024. 年」のような行で、番号付きリストを始めないよう、1 から始まるものだけにする
  if (m && m[4] && (!/^\d/.test(m[2]!) || /^1[.)]$/.test(m[2]!))) return true;
  return t.includes("|") && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]!.t) && lines[i + 1]!.t.includes("-");
}

function parseLines(lines: Line[]): Block[] {
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const t = line.t;
    if (isBlank(t)) {
      i++;
      continue;
    }

    // コードブロック
    let m = t.match(FENCE);
    if (m) {
      const indent = m[1]!.length;
      const fence = m[2]!;
      const body: string[] = [];
      let j = i + 1;
      for (; j < lines.length; j++) {
        const lt = lines[j]!.t;
        if (lt.trim().startsWith(fence[0]!.repeat(fence.length)) && lt.trim().replace(new RegExp(`^\\${fence[0]}+`), "").trim() === "") break;
        body.push(lt.replace(new RegExp(`^ {0,${indent}}`), ""));
      }
      const end = Math.min(j, lines.length - 1);
      out.push({ type: "code", start: line.n, end: lines[end]!.n, lang: m[3]!.toLowerCase(), code: body.join("\n") });
      i = j + 1;
      continue;
    }

    // 見出し
    m = t.match(HEADING);
    if (m) {
      out.push({ type: "heading", start: line.n, end: line.n, level: m[1]!.length, text: m[2] ?? "" });
      i++;
      continue;
    }

    // 区切り線
    if (HR.test(t)) {
      out.push({ type: "hr", start: line.n, end: line.n });
      i++;
      continue;
    }

    // 表
    if (t.includes("|") && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]!.t) && lines[i + 1]!.t.includes("-")) {
      const head = splitRow(t);
      const align = splitRow(lines[i + 1]!.t).map((c): Align => {
        const l = c.startsWith(":");
        const r = c.endsWith(":");
        return l && r ? "center" : r ? "right" : l ? "left" : "";
      });
      const rows: string[][] = [];
      let j = i + 2;
      for (; j < lines.length && !isBlank(lines[j]!.t) && lines[j]!.t.includes("|"); j++) rows.push(splitRow(lines[j]!.t));
      out.push({ type: "table", start: line.n, end: lines[j - 1]!.n, head, align, rows });
      i = j;
      continue;
    }

    // 引用
    if (QUOTE.test(t)) {
      const inner: Line[] = [];
      let j = i;
      for (; j < lines.length && QUOTE.test(lines[j]!.t); j++) inner.push({ t: lines[j]!.t.replace(QUOTE, ""), n: lines[j]!.n });
      out.push({ type: "quote", start: line.n, end: lines[j - 1]!.n, children: parseLines(inner) });
      i = j;
      continue;
    }

    // リスト
    m = t.match(LIST);
    if (m && (m[4] || i + 1 < lines.length)) {
      const ordered = /^\d/.test(m[2]!);
      const baseIndent = m[1]!.length;
      const items: ListItem[] = [];
      let j = i;
      while (j < lines.length) {
        const im = lines[j]!.t.match(LIST);
        if (!im || /^\d/.test(im[2]!) !== ordered || im[1]!.length > baseIndent + 3) break;
        const contentIndent = im[1]!.length + im[2]!.length + Math.max(1, Math.min(im[3]!.length, 4));
        const body: Line[] = [{ t: im[4]!, n: lines[j]!.n }];
        let k = j + 1;
        for (; k < lines.length; k++) {
          const lt = lines[k]!.t;
          if (isBlank(lt)) {
            // 空行の次が、この項目の中身（字下げした行）なら続ける
            const next = lines.slice(k + 1).find((l) => !isBlank(l.t));
            if (next && next.t.match(/^ */)![0].length >= contentIndent) {
              body.push({ t: "", n: lines[k]!.n });
              continue;
            }
            break;
          }
          const ind = lt.match(/^ */)![0].length;
          if (ind >= contentIndent) {
            body.push({ t: lt.slice(contentIndent), n: lines[k]!.n });
            continue;
          }
          // 字下げの浅い行: 次の項目やほかのブロックなら終わり。そうでなければ前の行の続き（怠けた続きの行）
          if (LIST.test(lt) || startsBlock(lines, k)) break;
          body.push({ t: lt.trim(), n: lines[k]!.n });
        }
        let checked: boolean | null = null;
        const task = body[0]!.t.match(/^\[([ xX])\]\s+/);
        if (task) {
          checked = task[1] !== " ";
          body[0] = { t: body[0]!.t.slice(task[0].length), n: body[0]!.n };
        }
        while (body.length > 1 && isBlank(body.at(-1)!.t)) body.pop();
        items.push({ start: lines[j]!.n, end: body.at(-1)!.n, checked, children: parseLines(body) });
        j = k;
        // 項目と項目の間の空行は飛ばして、次の項目を探す
        while (j < lines.length && isBlank(lines[j]!.t)) {
          const next = lines.slice(j).find((l) => !isBlank(l.t));
          if (!next || !LIST.test(next.t)) break;
          j++;
        }
      }
      if (items.length) {
        out.push({ type: "list", start: line.n, end: items.at(-1)!.end, ordered, startNumber: ordered ? parseInt(m[2]!, 10) : 1, items });
        i = j;
        continue;
      }
    }

    // 段落
    const para: Line[] = [line];
    let j = i + 1;
    for (; j < lines.length && !isBlank(lines[j]!.t) && !startsBlock(lines, j); j++) para.push(lines[j]!);
    out.push({ type: "para", start: line.n, end: para.at(-1)!.n, text: para.map((l) => l.t.trim()).join("\n") });
    i = j;
  }
  return out;
}

export function parseMarkdown(src: string): Block[] {
  return parseLines(src.replace(/\r\n?/g, "\n").split("\n").map((t, i) => ({ t: t.replace(/\t/g, "    "), n: i + 1 })));
}
