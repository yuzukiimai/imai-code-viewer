// 検索の「対象」「除外」のパスの指定。カンマで区切って何個でも書ける。
// - * は / 以外の何文字でも、** はフォルダをまたいで何文字でも、? は 1 文字
// - / を含まないもの（*.ts・docs など）は、どの階層でも当たる
// - フォルダに当たれば、その中のファイルも当たる（docs → docs/a.md も）
const toRe = (glob: string) => {
  let src = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === "*" && glob[i + 1] === "*") {
      i++;
      if (glob[i + 1] === "/") {
        i++;
        src += "(?:.*/)?";
      } else src += ".*";
    } else if (c === "*") src += "[^/]*";
    else if (c === "?") src += "[^/]";
    else src += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${src}$`);
};

/** 指定の文字から、パスに当たるかを調べる関数を作る。何も書いていなければ null */
export function pathMatcher(spec: string): ((path: string) => boolean) | null {
  const res = spec
    .split(",")
    .map((x) => x.trim().replace(/^\.?\//, "").replace(/\/$/, ""))
    .filter(Boolean)
    .map((x) => toRe(x.includes("/") ? x : `**/${x}`));
  if (!res.length) return null;
  return (path) => {
    const parts = path.split("/");
    for (let i = parts.length; i > 0; i--) {
      const p = parts.slice(0, i).join("/");
      if (res.some((r) => r.test(p))) return true;
    }
    return false;
  };
}
