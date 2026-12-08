// ブロックを HTML の文字にする。文字はすべてエスケープしてから、決まった形だけをタグにする。
// リンクは data-〇〇 の属性で印を付け、クリックは画面の側（features/markdown/useRichContent.ts）で受ける。
//   a.file-link[data-path][data-line]  見ているフォルダの中のファイル
//   a.dir-link[data-dir]               見ているフォルダの中のフォルダ（左のツリーで見せる）
//   a.anchor-link[data-anchor]         同じ文書の見出し
//   div.mermaid-block[data-src]        マーメイドの図（あとで描く）
import { highlight } from "../highlight.ts";
import { esc } from "../html.ts";
import { resolveLink, slugOf, type LinkContext, type LinkTarget } from "./links.ts";
import { parseMarkdown, type Block } from "./parse.ts";

export type RenderOptions = LinkContext & {
  /** 画像のファイルの URL。無ければ画像は出さない */
  imageUrl?: (path: string) => string;
  /** 見出しの id の数え方（同じ見出しが 2 つ目なら -1 を付ける。文書ごとに 1 つ作って渡す） */
  slugs?: Map<string, number>;
};

/** コードブロックの言語の名前から、色付けに使うファイル名 */
const LANG_FILE: Record<string, string> = {
  typescript: "x.ts", javascript: "x.js", shell: "x.sh", console: "x.sh", python: "x.py",
  dockerfile: "Dockerfile", docker: "Dockerfile", markdown: "x.md", golang: "x.go", rust: "x.rs",
};
const langFile = (lang: string) => LANG_FILE[lang] ?? `x.${lang}`;

const IMAGE = /\.(png|jpe?g|gif|webp|svg)$/i;

function link(label: string, target: LinkTarget, rawUrl: string): string {
  switch (target.kind) {
    case "external":
      return `<a href="${esc(target.url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    case "file": {
      const line = target.line ? ` data-line="${target.line}"${target.end ? ` data-end="${target.end}"` : ""}` : "";
      return `<a href="#" class="file-link" data-path="${esc(target.path)}"${line} title="${esc(target.path)}">${label}</a>`;
    }
    case "dir":
      return `<a href="#" class="dir-link" data-dir="${esc(target.path)}" title="${esc(target.path)}/">${label}</a>`;
    case "anchor":
      return `<a href="#" class="anchor-link" data-anchor="${esc(target.slug)}">${label}</a>`;
    default:
      return `<span class="dead-link" title="リンク先が見つかりません: ${esc(rawUrl)}">${label}</span>`;
  }
}

/** 1 行の中の飾り（コード・リンク・画像・太字・斜体・取り消し線） */
export function renderInline(text: string, o: RenderOptions): string {
  // コードの部分は先に取り出して、中の記号を飾りとして読まないようにする
  const codes: string[] = [];
  let s = text.replace(/`([^`]+)`/g, (_, c: string) => `\u0000${codes.push(c) - 1}\u0000`);
  s = esc(s);
  const unesc = (x: string) => x.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const plainCodes = (x: string) => x.replace(/\u0000(\d+)\u0000/g, (_, n) => esc(codes[+n]!));

  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;.*?&quot;)?\)/g, (_, alt: string, url: string) => {
    const r = resolveLink(unesc(url), o);
    if (r.kind === "file" && IMAGE.test(r.path) && o.imageUrl) return `<img src="${esc(o.imageUrl(r.path))}" alt="${plainCodes(alt)}" loading="lazy">`;
    if (r.kind === "external") return `<span class="dead-link" title="外のサイトの画像は読み込みません">[画像: ${plainCodes(alt)}]</span>`;
    return `<span class="dead-link">[画像: ${plainCodes(alt)}]</span>`;
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;.*?&quot;)?\)/g, (_, label: string, url: string) => link(label, resolveLink(unesc(url), o), unesc(url)));
  s = s.replace(/&lt;(https?:\/\/[^\s&]+)&gt;/g, (_, u: string) => link(u, { kind: "external", url: unesc(u) }, u));
  s = s.replace(/(^|[\s（(])(https?:\/\/[^\s<）)]+)/g, (_, pre: string, u: string) => `${pre}${link(u, { kind: "external", url: unesc(u) }, u)}`);
  s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/__(.+?)__/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\*)/g, "$1<em>$2</em>");
  s = s.replace(/~~(.+?)~~/g, "<del>$1</del>");

  // コードを戻す。`パス` や `パス:行` がフォルダの中のファイルを指していれば、押すと開くリンクにする
  return s.replace(/\u0000(\d+)\u0000/g, (_, n) => {
    const c = codes[+n]!;
    const m = c.match(/^([\w./@-]+?)(?::(\d+)(?:[-〜](\d+))?)?$/);
    if (m && /[/.]/.test(m[1]!)) {
      const r = resolveLink(m[1]!, o);
      if (r.kind === "dir") return link(`<code>${esc(c)}</code>`, r, c);
      if (r.kind === "file") {
        return link(`<code>${esc(c)}</code>`, { ...r, ...(m[2] ? { line: Number(m[2]) } : {}), ...(m[3] ? { end: Number(m[3]) } : {}) }, c);
      }
    }
    return `<code>${esc(c)}</code>`;
  });
}

const inlineLines = (text: string, o: RenderOptions) => text.split("\n").map((l) => renderInline(l, o)).join("<br>");

export function renderBlock(b: Block, o: RenderOptions, tight = false): string {
  switch (b.type) {
    case "heading": {
      const plain = b.text.replace(/[`*_~]/g, "");
      const base = slugOf(plain);
      const n = o.slugs?.get(base) ?? 0;
      o.slugs?.set(base, n + 1);
      return `<h${b.level} id="${esc(n ? `${base}-${n}` : base)}">${renderInline(b.text, o)}</h${b.level}>`;
    }
    case "para":
      return tight ? inlineLines(b.text, o) : `<p>${inlineLines(b.text, o)}</p>`;
    case "code":
      if (b.lang === "mermaid") return `<div class="mermaid-block" data-src="${esc(b.code)}"></div>`;
    {
      // 1 行ずつに元の行（data-l）を付ける（コードブロックの 1 行にも質問できるように）
      const hl = b.lang ? highlight(b.code, langFile(b.lang)) : b.code.split("\n").map(esc);
      const lines = hl.map((h, k) => `<span class="cl" data-l="${b.start + 1 + k}">${h}</span>`).join("");
      return `${b.lang ? `<div class="code-lang">${esc(b.lang)}</div>` : ""}<pre class="code-block${b.lang ? " has-lang" : ""}"><code>${lines}</code></pre>`;
    }
    case "hr":
      return "<hr>";
    case "quote":
      return `<blockquote>${b.children.map((c) => renderBlock(c, o)).join("")}</blockquote>`;
    case "table": {
      const cell = (tag: string, s: string, i: number) => `<${tag}${b.align[i] ? ` style="text-align:${b.align[i]}"` : ""}>${renderInline(s, o)}</${tag}>`;
      // data-l は元の行（表の行・リストの項目にも質問できるように）
      const head = `<tr data-l="${b.start}">${b.head.map((h, i) => cell("th", h, i)).join("")}</tr>`;
      const rows = b.rows.map((r, k) => `<tr data-l="${b.start + 2 + k}">${b.head.map((_, i) => cell("td", r[i] ?? "", i)).join("")}</tr>`).join("");
      return `<div class="table-wrap"><table><thead>${head}</thead><tbody>${rows}</tbody></table></div>`;
    }
    case "list": {
      const tag = b.ordered ? "ol" : "ul";
      const start = b.ordered && b.startNumber !== 1 ? ` start="${b.startNumber}"` : "";
      // 段落が 1 つだけの項目は、<p> で囲まない（行の間が空きすぎないように）
      const items = b.items
        .map((it) => {
          const onlyPara = it.children.filter((c) => c.type === "para").length <= 1;
          const box = it.checked === null ? "" : `<input type="checkbox" disabled${it.checked ? " checked" : ""}> `;
          return `<li data-l="${it.start}-${it.end}"${it.checked !== null ? ' class="task"' : ""}>${box}${it.children.map((c) => renderBlock(c, o, onlyPara)).join("")}</li>`;
        })
        .join("");
      return `<${tag}${start}>${items}</${tag}>`;
    }
  }
}

/** 文書をまるごと HTML にする（Claude の回答など、行への質問が要らない所で使う） */
export function markdownToHtml(src: string, o: RenderOptions): string {
  const opts = { ...o, slugs: new Map<string, number>() };
  return parseMarkdown(src)
    .map((b) => renderBlock(b, opts))
    .join("");
}
