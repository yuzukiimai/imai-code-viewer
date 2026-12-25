// プレビューで真っ白になりそうな HTML か。真っ白のときに、理由を出すために使う（viewer/CodeView.tsx の HtmlPreview）。
// アプリの HTML（React・Preact など）は中身が空で、スクリプトが後から画面を描く。そのスクリプトがプレビューで読めないと、何も出ない。

/** 文字が無くても、見えるもの */
const VISIBLE = /<(img|svg|canvas|video|audio|iframe|object|embed|input|button|select|textarea|hr|table|picture|frameset)\b/i;

const attr = (tag: string, name: string) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3] ?? "").trim() : null;
};

/** そのスクリプトをプレビューで読めない理由。読めるなら null */
function blockedBy(tag: string, src: string): string | null {
  if (/^(https?:)?\/\//i.test(src)) return "外のサイトのファイルは、安全のため読みません";
  if (/\.(tsx?|jsx|mts|vue|svelte)([?#]|$)/i.test(src)) return "ビルドする前のコードなので、ブラウザではそのまま動きません";
  if (src.startsWith("/")) return "「/」で始まるパスは、プレビューでは場所が合わず読めません";
  if (attr(tag, "type")?.toLowerCase() === "module") return "type=\"module\" のスクリプトは、安全のための枠の中では読めません";
  return null;
}

/** 真っ白になりそうなら、読めないスクリプトとその理由。そうでなければ null */
export function blankReason(html: string): { src: string; why: string } | null {
  const text = html.replace(/<!--[\s\S]*?-->/g, "");
  const tags = text.match(/<script\b[^>]*>/gi) ?? [];
  let found: { src: string; why: string } | null = null;
  for (const tag of tags) {
    const src = attr(tag, "src");
    if (!src) continue;
    const why = blockedBy(tag, src);
    // 読めるスクリプトがあれば、それが画面を描くかもしれない
    if (!why) return null;
    found ??= { src, why };
  }
  if (!found) return null;
  // <noscript> の中は、スクリプトが動く枠では出ない
  const body = text
    .replace(/<head\b[\s\S]*?<\/head>/i, "")
    .replace(/<(script|style|noscript|template|title)\b[\s\S]*?<\/\1\s*>/gi, "");
  if (VISIBLE.test(body)) return null;
  return body.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, "").trim() ? null : found;
}
