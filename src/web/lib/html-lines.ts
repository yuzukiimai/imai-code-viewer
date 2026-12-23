// HTML のプレビューで選んだ文が、元の HTML の何行目かを探す（viewer/HtmlPreview.tsx）。
// 画面の文字は、空白・改行・大文字小文字（CSS の text-transform）が元と違うことがあるので、それを無いものとして比べる。
// 同じ文がいくつもあれば、選んだ所の前の文字がいちばん長く合うものにする。スクリプトが描いた文は見つからない（null）

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", reg: "®", trade: "™", hellip: "…", mdash: "—", ndash: "–", laquo: "«", raquo: "»", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•", middot: "·", times: "×", rarr: "→", larr: "←", uarr: "↑", darr: "↓", yen: "¥" };

function decode(e: string): string | null {
  const m = /^&#(x[\da-f]+|\d+);?$/i.exec(e);
  if (m) {
    const n = /^x/i.test(m[1]!) ? parseInt(m[1]!.slice(1), 16) : Number(m[1]);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : null;
  }
  return ENTITY[e.slice(1).replace(/;$/, "")] ?? null;
}

const fold = (s: string) => s.replace(/\s+/g, "").toLowerCase();

/** 画面に出ない所（コメント・スクリプトなど）、タグ、文字の参照（&amp; など）、ほかの 1 文字 */
const TOKEN = /<!--[\s\S]*?(?:-->|$)|<(script|style|noscript|template|title)\b[\s\S]*?(?:<\/\1\s*>|$)|<!?\/?[a-z](?:"[^"]*"|'[^']*'|[^>"'])*>|&(?:#x[\da-f]+|#\d+|[a-z]+);?|[\s\S]/gi;

export function findLines(html: string, text: string, before: string): { start: number; end: number } | null {
  const want = fold(text);
  if (!want) return null;
  let hay = "";
  const lines: number[] = [];
  let line = 1;
  for (const [t] of html.matchAll(TOKEN)) {
    const tag = t.length > 1 && t[0] === "<";
    if (!tag) {
      const s = fold(t[0] === "&" && t.length > 1 ? (decode(t) ?? t) : t);
      hay += s;
      for (let i = 0; i < s.length; i++) lines.push(line);
    }
    for (let i = t.indexOf("\n"); i >= 0; i = t.indexOf("\n", i + 1)) line++;
  }
  const prev = fold(before);
  let best = -1;
  let bestLen = -1;
  for (let i = hay.indexOf(want); i >= 0; i = hay.indexOf(want, i + 1)) {
    let n = 0;
    while (n < prev.length && n < i && prev[prev.length - 1 - n] === hay[i - 1 - n]) n++;
    if (n > bestLen) [best, bestLen] = [i, n];
  }
  return best < 0 ? null : { start: lines[best]!, end: lines[best + want.length - 1]! };
}
