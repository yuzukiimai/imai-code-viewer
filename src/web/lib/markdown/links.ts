// Markdown の中のリンク先を、見ているフォルダの中のパスに直す。

export type LinkTarget =
  | { kind: "external"; url: string }
  | { kind: "file"; path: string; line?: number; end?: number }
  | { kind: "dir"; path: string }
  | { kind: "anchor"; slug: string }
  | { kind: "none" };

export type LinkContext = {
  /** リンクを書いた文書のあるフォルダ（"docs" など。ルートなら ""） */
  dir: string;
  isFile: (path: string) => boolean;
  /** フォルダか（無ければ、フォルダへのリンクは作らない） */
  isDir?: (path: string) => boolean;
};

/** 見出しの文字から、#見出し のリンク先の名前を作る（GitHub と同じく、小文字にして空白を - にする） */
export const slugOf = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

export function resolveLink(url: string, ctx: LinkContext): LinkTarget {
  if (/^(https?:|mailto:)/i.test(url)) return { kind: "external", url };
  if (/^[a-z][\w+.-]*:/i.test(url)) return { kind: "none" }; // javascript: などは使わない
  const [p0 = "", hash = ""] = url.split("#");
  if (!p0) return { kind: "anchor", slug: slugOf(decode(hash)) };
  const parts = p0.startsWith("/") || !ctx.dir ? [] : ctx.dir.split("/");
  for (const seg of p0.replace(/^\//, "").split("/")) {
    if (seg === "..") parts.pop();
    else if (seg && seg !== ".") parts.push(seg);
  }
  const lines = hash.match(/^L(\d+)(?:-L?(\d+))?/);
  const pos = lines ? { line: Number(lines[1]), ...(lines[2] ? { end: Number(lines[2]) } : {}) } : {};
  const target = decode(parts.join("/"));
  if (ctx.isFile(target)) return { kind: "file", path: target, ...pos };
  // ルートからのパスで書いたもの
  if (!p0.startsWith(".") && ctx.isFile(decode(p0))) return { kind: "file", path: decode(p0), ...pos };
  // フォルダ（押すと、左のツリーでそのフォルダを開いて見せる）
  const dir = target.replace(/\/$/, "");
  if (dir && ctx.isDir?.(dir)) return { kind: "dir", path: dir };
  const rootDir = decode(p0).replace(/^\/|\/$/g, "");
  if (!p0.startsWith(".") && rootDir && ctx.isDir?.(rootDir)) return { kind: "dir", path: rootDir };
  return { kind: "none" };
}
