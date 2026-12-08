// 開いているファイルに関係する文書（.md）を探す。文書を開いているときは、その文書に出てくるコード（ファイル・フォルダ）も返す。
// どのフォルダでも使える決まりだけを持つ（設計書・ADR の置き場所などの決まりは、プロジェクト固有なので持たない）。
// 点数: パスが書いてある 10、文書からの相対パスのリンク 10、パスの後ろの部分（checkouts/x.ts）8、フォルダが書いてある 4（深いフォルダほど +1）、ファイル名が書いてある 5、同じ・上のフォルダの README 3
import { dirname, posix } from "node:path";
import type { RelatedDocs } from "../../shared/types.ts";
import type { FileSource } from "./file-source.ts";

const DOC_RE = /\.(?:md|mdx|markdown)$/i;
/** 読む文書の数の上限（大きなフォルダで遅くならないように） */
const MAX_DOCS = 3000;
const MAX_ITEMS = 30;
const MAX_CODE = 60;
/** 多くのフォルダにある、よくある名前。ファイル名だけでは結び付けない */
const GENERIC = /^(?:index|main|app|mod|lib|types?|schema|config|constants?|utils?|helpers?|common|handler|request|routes?|test|README|CHANGELOG|package)\.[\w.]+$/i;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const titleOf = (text: string) => (/^#\s+(.+)$/m.exec(text)?.[1] ?? "").replace(/`/g, "").trim();

/** profile.json の docs.rules（このパスのファイルには、この文書）。点数は 2 */
export type DocRule = { pattern: string; doc: string; why: string };

export function relatedDocs(path: string, files: Pick<FileSource, "list" | "read">, rules: DocRule[] = []): RelatedDocs {
  const all = files.list();
  const docs = all.filter((f) => DOC_RE.test(f) && f !== path).slice(0, MAX_DOCS);
  const segs = path.split("/");
  const base = segs.at(-1) ?? path;
  const baseRe = GENERIC.test(base) || base.length < 4 ? null : new RegExp(`(?:^|[\`/\\s("'\\[])${escapeRe(base)}(?![\\w.-]*[\\w-])`, "m");
  // パスの後ろの部分（2 段以上。長いものから）。前が名前の文字でないときだけ当てる
  const tails = segs.slice(1, -1).map((_, i) => segs.slice(i + 1).join("/")).map((tail) => ({ tail, re: new RegExp(`(?<![\\w.-])${escapeRe(tail)}(?![\\w-])`) }));
  const found = new Map<string, { score: number; reasons: string[]; title: string }>();
  const texts = new Map<string, string>();
  const add = (d: string, score: number, reason: string) => {
    const r = found.get(d) ?? { score: 0, reasons: [], title: "" };
    r.score += score;
    if (!r.reasons.includes(reason)) r.reasons.push(reason);
    found.set(d, r);
  };

  let hit: (typeof tails)[number] | undefined;
  for (const d of docs) {
    const res = files.read(d);
    if (!("text" in res)) continue;
    const t = res.text;
    texts.set(d, t);
    const rel = posix.relative(posix.dirname(d), path);
    if (t.includes(path)) add(d, 10, "このファイルのパスが書いてある");
    else if (rel !== path && (t.includes(`](${rel}`) || t.includes(`](./${rel}`))) add(d, 10, "このファイルへのリンクがある");
    else if ((hit = tails.find((x) => x.re.test(t)))) add(d, 8, `パスの一部（${hit.tail}）が書いてある`);
    else if (baseRe?.test(t)) add(d, 5, `ファイル名（${base}）が書いてある`);
    // フォルダ（2 段以上。src/ のような浅いものは、どの文書にも出るので数えない）。深いものから見て、最初に当たったものだけ
    for (let i = segs.length - 1; i >= 2; i--) {
      const dir = segs.slice(0, i).join("/");
      if (t.includes(`${dir}/`) || t.includes(`\`${dir}\``)) {
        add(d, 4 + (i - 2), `フォルダ（${dir}/）が書いてある`);
        break;
      }
    }
    // 同じフォルダ・上のフォルダの README（そのフォルダの説明のことが多い）。一番上の README は、一番上のファイルのときだけ
    if (/(^|\/)README\.md$/i.test(d)) {
      const dd = posix.dirname(d);
      const pd = posix.dirname(path);
      if (dd === pd) add(d, 3, "このファイルと同じフォルダの README");
      else if (dd !== "." && pd.startsWith(`${dd}/`)) add(d, 2, `上のフォルダ（${dd}/）の README`);
    }
  }
  // profile の決まり（文書を開いているときは使わない）
  if (!DOC_RE.test(path)) {
    const set = new Set(docs);
    for (const r of rules) {
      let ok = false;
      try {
        ok = new RegExp(r.pattern).test(path);
      } catch {
        // 作れない正規表現は使わない
      }
      if (!ok || !set.has(r.doc)) continue;
      add(r.doc, 2, r.why || "プロジェクトの決まり（profile.json）");
      if (!texts.has(r.doc)) {
        const res = files.read(r.doc);
        if ("text" in res) texts.set(r.doc, res.text);
      }
    }
  }
  const items = [...found.entries()]
    .map(([d, r]) => ({ path: d, title: titleOf(texts.get(d) ?? "") || (d.split("/").at(-1) ?? d), score: r.score, reasons: r.reasons }))
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
    .slice(0, MAX_ITEMS);

  return { docs: items, code: DOC_RE.test(path) ? codeIn(path, files, all) : [] };
}

/** 文書に出てくる、フォルダの中のファイル・フォルダ（`パス` の書き方・リンク・パスらしい文字） */
function codeIn(path: string, files: Pick<FileSource, "read">, all: string[]): { path: string; dir: boolean }[] {
  const res = files.read(path);
  if (!("text" in res)) return [];
  const fileSet = new Set(all);
  const dirSet = new Set<string>();
  for (const f of all) for (let i = f.indexOf("/"); i > 0; i = f.indexOf("/", i + 1)) dirSet.add(f.slice(0, i));
  const here = dirname(path) === "." ? "" : dirname(path);
  const out = new Map<string, boolean>();
  const tryAdd = (raw: string) => {
    let p = raw.replace(/[),.。、:;]+$/, "").replace(/#.*$/, "").replace(/:\d+(?:[-:]\d+)?$/, "");
    if (!p || /^[a-z]+:/i.test(p) || p.startsWith("#")) return;
    p = p.replace(/^\.\//, "").replace(/\/$/, "");
    for (const c of [p, here ? posix.normalize(`${here}/${p}`) : null]) {
      if (!c || c.startsWith("..") || c === path) continue;
      if (fileSet.has(c)) return void out.set(c, false);
      if (dirSet.has(c)) return void out.set(c, true);
    }
  };
  for (const m of res.text.matchAll(/`([^`\s]+)`|\]\(([^)\s]+)\)|(?:^|[\s(（])((?:\.{0,2}\/)?[\w.-]+\/[\w./-]+)/gm)) {
    tryAdd(m[1] ?? m[2] ?? m[3] ?? "");
    if (out.size >= MAX_CODE) break;
  }
  return [...out].map(([p, dir]) => ({ path: p, dir }));
}
