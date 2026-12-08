// JS・TS 以外のファイルの「このファイルは何か」。
// - 先頭のコメント（# の行）。シェバン（#!）や書式の指定（# syntax=）は飛ばす。Markdown は最初の段落
// - 中身の目次。Markdown は見出し、YAML・JSON・TOML はいちばん外側のキー（compose の services の中の名前も）、Dockerfile は FROM、
//   Python は def・class、シェルは関数

export type PlainOutline = {
  comment: string;
  commentLine: number;
  commentOf: string;
  outline: { label: string; line: number; depth: number }[];
  lines: number;
};

const MAX_COMMENT = 400;
const clip = (s: string) => (s.length > MAX_COMMENT ? `${s.slice(0, MAX_COMMENT)}…` : s);

export function outlinePlain(path: string, text: string): PlainOutline {
  const name = path.split("/").at(-1) ?? path;
  return { ...plainComment(text, name), outline: plainOutline(text, name), lines: text.split("\n").length };
}

function plainOutline(text: string, name: string) {
  const lines = text.split("\n");
  const out: PlainOutline["outline"] = [];
  if (/\.(md|markdown)$/i.test(name)) {
    let fence = false;
    lines.forEach((l, i) => {
      if (/^(```|~~~)/.test(l)) fence = !fence;
      const m = !fence && l.match(/^(#{1,3})\s+(.+)/);
      if (m) out.push({ label: m[2]!.trim(), line: i + 1, depth: m[1]!.length - 1 });
    });
  } else if (/\.ya?ml$/i.test(name)) {
    let inServices = false;
    lines.forEach((l, i) => {
      const top = l.match(/^([A-Za-z_.][\w.-]*):/);
      if (top) {
        out.push({ label: top[1]!, line: i + 1, depth: 0 });
        inServices = /^(services|jobs)$/.test(top[1]!);
        return;
      }
      const sub = inServices && l.match(/^ {2}([A-Za-z_.][\w.-]*):/);
      if (sub) out.push({ label: sub[1]!, line: i + 1, depth: 1 });
    });
  } else if (/\.jsonc?$/i.test(name)) {
    lines.forEach((l, i) => {
      const m = l.match(/^ {2}"([^"]+)"\s*:/) ?? l.match(/^\t"([^"]+)"\s*:/);
      if (m) out.push({ label: m[1]!, line: i + 1, depth: 0 });
    });
  } else if (/\.toml$/i.test(name)) {
    lines.forEach((l, i) => {
      const m = l.match(/^\[([^\]]+)\]/);
      if (m) out.push({ label: `[${m[1]}]`, line: i + 1, depth: 0 });
    });
  } else if (/\.py$/i.test(name)) {
    lines.forEach((l, i) => {
      const m = l.match(/^(\s*)(?:async\s+)?(def|class)\s+(\w+)/);
      if (m) out.push({ label: m[3]!, line: i + 1, depth: m[1]!.length ? 1 : 0 });
    });
  } else if (/\.(sh|bash|zsh)$/i.test(name)) {
    lines.forEach((l, i) => {
      const m = l.match(/^(?:function\s+)?([\w-]+)\s*\(\)\s*\{?/) ?? l.match(/^function\s+([\w-]+)/);
      if (m) out.push({ label: m[1]!, line: i + 1, depth: 0 });
    });
  } else if (/^Dockerfile|\.dockerfile$/i.test(name)) {
    lines.forEach((l, i) => {
      const m = l.match(/^FROM\s+\S+(?:\s+AS\s+(\S+))?/i);
      if (m) out.push({ label: m[1] ? `段階 ${m[1]}` : l.trim(), line: i + 1, depth: 0 });
    });
  }
  return out.slice(0, 80);
}

function plainComment(text: string, name: string): Pick<PlainOutline, "comment" | "commentLine" | "commentOf"> {
  const none = { comment: "", commentLine: 0, commentOf: "" };
  const lines = text.split("\n");
  if (/\.(md|markdown)$/i.test(name)) {
    // 先頭の --- で囲んだ設定（front matter）は飛ばす
    if (lines[0]?.trim() === "---") {
      const e = lines.findIndex((l, k) => k > 0 && l.trim() === "---");
      if (e > 0) for (let k = 0; k <= e; k++) lines[k] = "";
    }
    const i = lines.findIndex((l) => l.trim() && !/^(#|>|\||```|~~~|[-*] |<)/.test(l));
    if (i < 0) return none;
    const para: string[] = [];
    for (let j = i; j < lines.length && lines[j]!.trim() && !/^(#|[-*] |\||>|```)/.test(lines[j]!.trim()); j++) para.push(lines[j]!.trim());
    // Markdown の書き方を外す: [文字](リンク) → 文字、`コード` → コード、**強調** → 強調
    const plain = para
      .join(" ")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/`([^`]*)`/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "$1");
    return { comment: clip(plain), commentLine: i + 1, commentOf: "file" };
  }
  if (!/\.(ya?ml|toml|sh|bash|zsh|py|rb|conf|ini|env\.example)$|^(Dockerfile|Makefile)|^\./i.test(name) && !/^#/.test(lines[0] ?? "")) return none;
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!.trim();
    if (!out.length && (l.startsWith("#!") || /^#\s*(syntax|escape|check)=/.test(l) || /^#\s*(shellcheck|yaml-language-server|-\*-)/.test(l) || l === "---")) continue;
    if (!out.length && !l) continue;
    if (!l.startsWith("#")) break;
    if (!out.length) start = i + 1;
    out.push(l.replace(/^#+\s?/, ""));
  }
  const c = out.join("\n").trim();
  return c ? { comment: clip(c), commentLine: start, commentOf: "file" } : none;
}
