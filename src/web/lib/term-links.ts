// 説明の文の中の言葉を、前提知識・用語集へのリンクにする。
// - 前提知識は見出し（「・」「 / 」で分ける。（…）は除く）・英語の名前（1 語のもの）・keys、用語集は言葉と別名
// - 1 つの説明の中では、同じ項目は最初の 1 回だけ。コード・ボタン・リンクの中は触らない
// - 英字の言葉は単語の区切りで、日本語は文字の一致で探す。長い言葉を先に探す
// リンクは <span class="termlink" data-term="primer:id">。押したときの処理は Workspace が受ける
import type { GlossaryEntry, PrimerCategory } from "../../shared/types.ts";

export type TermRef = { kind: "primer" | "glossary"; id: string; one: string; label: string };
export type TermIndex = { re: RegExp; byKey: Map<string, TermRef> } | null;

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function buildTermIndex(primer: PrimerCategory[], glossary: GlossaryEntry[]): TermIndex {
  const byKey = new Map<string, TermRef>();
  const add = (k: string, v: Omit<TermRef, "label">) => {
    const t = k.trim();
    if (t.length < 2 || byKey.has(t.toLowerCase())) return;
    byKey.set(t.toLowerCase(), { ...v, label: t });
  };
  for (const c of primer)
    for (const it of c.items) {
      const v = { kind: "primer" as const, id: it.id, one: it.one };
      for (const k of it.keys ?? []) add(k, v);
      for (const part of it.term.replace(/（[^）]*）/g, "").split("・")) for (const k of part.split(/\s*\/\s*/)) add(k, v);
      for (const k of it.en.split(/\s*\/\s*|・/)) if (/^[A-Za-z][\w.-]{1,40}$/.test(k.trim())) add(k, v);
    }
  for (const g of glossary) for (const k of [g.term, ...g.aliases]) add(k, { kind: "glossary", id: g.id, one: g.desc });
  const keys = [...byKey.values()].map((v) => v.label).sort((a, b) => b.length - a.length);
  if (!keys.length) return null;
  const alt = keys.map((k) => (/^[\w .$-]+$/.test(k) ? `(?<![\\w$])${escRe(k)}(?![\\w$])` : escRe(k))).join("|");
  return { re: new RegExp(alt, "gi"), byKey };
}

/** 文を、ただの文字と言葉に分ける（同じ項目は used にあれば飛ばす） */
export function splitTerms(text: string, idx: TermIndex, used: Set<string>, self?: string): (string | TermRef & { text: string })[] {
  if (!idx) return [text];
  const out: (string | (TermRef & { text: string }))[] = [];
  let last = 0;
  for (const m of text.matchAll(idx.re)) {
    const v = idx.byKey.get(m[0].toLowerCase());
    const key = v && `${v.kind}:${v.id}`;
    if (!v || used.has(key!) || (v.kind === "primer" && v.id === self)) continue;
    used.add(key!);
    if (m.index! > last) out.push(text.slice(last, m.index));
    out.push({ ...v, text: m[0] });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const SKIP = "code,pre,button,a,.termlink,input,textarea,select,kbd,.mermaid-block,svg,h1,h2,h3,h4";

/** 要素の中の文字を、言葉のリンクにする。何度呼んでもよい（もうリンクにした項目は、二度はしない） */
export function linkTerms(root: HTMLElement, idx: TermIndex, self?: string) {
  if (!idx) return;
  const used = new Set([...root.querySelectorAll<HTMLElement>(".termlink")].map((x) => x.dataset.term ?? ""));
  const nodes: Text[] = [];
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) if (n.textContent?.trim() && !n.parentElement?.closest(SKIP)) nodes.push(n as Text);
  for (const node of nodes) {
    const parts = splitTerms(node.textContent ?? "", idx, used, self);
    if (parts.length === 1 && typeof parts[0] === "string") continue;
    node.replaceWith(
      ...parts.map((p) => {
        if (typeof p === "string") return document.createTextNode(p);
        const s = document.createElement("span");
        s.className = "termlink";
        s.dataset.term = `${p.kind}:${p.id}`;
        s.title = `${p.kind === "primer" ? "前提知識" : "用語集"}: ${p.one}（押すと開く）`;
        s.textContent = p.text;
        return s;
      }),
    );
  }
}
