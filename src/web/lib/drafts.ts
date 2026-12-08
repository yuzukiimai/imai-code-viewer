// 書きかけの文（下書き）。範囲を選び直して入力欄が作り直されても、文を残す。
// ページを読み直すと消える。送った・やめたときに消す。
const drafts = new Map<string, string>();

export const getDraft = (key: string | undefined) => (key ? (drafts.get(key) ?? "") : "");
export function setDraft(key: string | undefined, text: string) {
  if (!key) return;
  if (text) drafts.set(key, text);
  else drafts.delete(key);
}
