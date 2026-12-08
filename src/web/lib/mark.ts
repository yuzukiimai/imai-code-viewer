// 色付け済みの HTML（タグと &amp; などの文字参照が入ったもの）の、元の文字の位置に <mark> を差し込む。
// タグを壊さないよう、<mark> がタグをまたぐときは、タグの前で閉じて後ろで開き直す。
// tag を渡すと、<mark> の代わりにそのタグで囲む（カッコの色分けの <span> など）。範囲は重ならず、前から順に並べて渡す。

export type MarkRange = {
  start: number;
  end: number;
  current?: boolean;
  /** 囲むタグ。name はタグの名前、attrs は属性（エスケープ済みの文字） */
  tag?: { name: string; attrs: string };
};

export function markInHtml(html: string, ranges: MarkRange[]): string {
  if (!ranges.length) return html;
  let out = "";
  let pos = 0; // 元の文字の位置
  let r = 0; // 今の範囲の番号
  let open = false;
  const openTag = () => {
    const t = ranges[r]!.tag;
    return t ? `<${t.name} ${t.attrs}>` : `<mark class="find-hit${ranges[r]!.current ? " current" : ""}">`;
  };
  const closeTag = () => `</${ranges[r]?.tag?.name ?? "mark"}>`;
  let i = 0;
  while (i < html.length) {
    // 範囲の終わり・始まり
    while (r < ranges.length && pos >= ranges[r]!.end) {
      if (open) {
        out += closeTag();
        open = false;
      }
      r++;
    }
    if (!open && r < ranges.length && pos >= ranges[r]!.start) {
      out += openTag();
      open = true;
    }
    const ch = html[i]!;
    if (ch === "<") {
      // タグは文字に数えない。<mark> を開いていれば、タグの前で閉じて後ろで開き直す
      const end = html.indexOf(">", i);
      const tag = html.slice(i, end + 1);
      out += open ? `${closeTag()}${tag}${openTag()}` : tag;
      i = end + 1;
      continue;
    }
    if (ch === "&") {
      // &amp; などは 1 文字
      const end = html.indexOf(";", i);
      out += html.slice(i, end + 1);
      i = end + 1;
    } else {
      out += ch;
      i++;
    }
    pos++;
  }
  if (open) out += closeTag();
  // 空の <mark></mark>（タグの前で閉じた直後に開き直したもの）は消す
  return out.replace(/<mark class="find-hit(?: current)?"><\/mark>/g, "").replace(/<span class="br [^"]*"[^>]*><\/span>/g, "").replace(/<span class="wd-(?:add|del)"><\/span>/g, "");
}
