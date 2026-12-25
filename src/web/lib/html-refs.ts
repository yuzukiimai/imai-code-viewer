// HTML が読んでいる、同じフォルダのファイル（CSS・画像・スクリプトなど）を拾う。プレビューを読み直すかを決めるため。
/** path: その HTML のパス。返すのは、フォルダの中のパス */
export function htmlRefs(text: string, path: string): Set<string> {
  const out = new Set<string>();
  const base = new URL(path.split("/").map(encodeURIComponent).join("/"), "http://x/");
  const add = (raw: string | undefined) => {
    const v = raw?.trim();
    if (!v || v.startsWith("#")) return;
    try {
      const u = new URL(v, base);
      if (u.origin === base.origin) out.add(decodeURIComponent(u.pathname.slice(1)));
    } catch {
      // URL として読めないものは、読み込まれない
    }
  };
  // リンク（a の href）は、読み込むものではないので数えない
  for (const m of text.matchAll(/<(?!a[\s>])[a-z][^>]*?\s(?:src|href|poster|data)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) add(m[1] ?? m[2] ?? m[3]);
  for (const m of text.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]+))\s*\)/gi)) add(m[1] ?? m[2] ?? m[3]);
  for (const m of text.matchAll(/(?:@import|\bfrom|\bimport)\s*["']([^"']+)["']/g)) add(m[1]);
  return out;
}
