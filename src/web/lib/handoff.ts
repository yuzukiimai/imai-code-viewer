// 画面の部品どうしの、小さな受け渡し。
// - lastWord: 最後にクリックした名前（⇧⌘F・⌘F・⌘K の欄に、はじめから入れる）
// - find: 検索の結果から開いたファイルで、同じ言葉のファイル内検索を開く
// - openSearch: ⇧⌘F で「検索」タブを開き、言葉を入れる
// - askAt: 行やファイル全体の質問欄を、文を入れて開く
// - revealDir: 左のツリーで、フォルダを開いて見せる（Markdown のフォルダへのリンク）
import type { SearchQuery } from "../../shared/types.ts";

let lastWord = "";
export const setLastWord = (w: string) => void (lastWord = w);

/** 選んでいる文字（1 行・100 文字まで）。無ければ "" */
export function selectedText(): string {
  const sel = getSelection()?.toString() ?? "";
  return sel.trim() && !sel.includes("\n") && sel.length <= 100 ? sel.trim() : "";
}
/** 選んでいる文字か、最後にクリックした名前 */
export function seedText(): string {
  return selectedText() || lastWord;
}
export const getLastWord = () => lastWord;

let pendingFind: { path: string; query: SearchQuery } | null = null;
export const FIND_EVENT = "icv-find";
export function handOffFind(path: string, query: SearchQuery) {
  pendingFind = { path, query };
  window.dispatchEvent(new Event(FIND_EVENT));
}
export function takeFind(path: string): SearchQuery | null {
  if (pendingFind?.path !== path) return null;
  const q = pendingFind.query;
  pendingFind = null;
  return q;
}

export const OPEN_SEARCH_EVENT = "icv-open-search";
/** weak: 欄が空のときだけ入れる（最後にクリックした名前。選んだ文字は、いつも入れる） */
export const openSearch = (q: string, weak = false) => window.dispatchEvent(new CustomEvent(OPEN_SEARCH_EVENT, { detail: { q, weak } }));

// askAt: 「選んだところに質問」などで、ファイルの行（start 0 ならファイル全体）の質問欄を、文を入れて開く。
// まだ開いていないファイルでも、開いたときに受け取れるように残しておく
export type AskAt = { path: string; start: number; end: number; text: string };
let pendingAsk: AskAt | null = null;
export const ASK_AT_EVENT = "icv-ask-at";
export function handOffAsk(a: AskAt) {
  pendingAsk = a;
  window.dispatchEvent(new Event(ASK_AT_EVENT));
}
export function takeAsk(path: string): AskAt | null {
  if (pendingAsk?.path !== path) return null;
  const a = pendingAsk;
  pendingAsk = null;
  return a;
}

export const REVEAL_DIR_EVENT = "icv-reveal-dir";
export const revealDir = (path: string) => window.dispatchEvent(new CustomEvent(REVEAL_DIR_EVENT, { detail: path }));
