// 参照の一覧の印（定義・import・代入）。言語サーバーは印をくれないので、行の文から見分ける。
export const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** 行の文から、定義・import・代入の印を見分ける（文字で見分ける） */
export function refTags(text: string, word: string): { def: boolean; imp: boolean; write: boolean } {
  const w = escRe(word);
  const t = text.trim();
  const imp = /^(import|export\s.*\sfrom\s|from\s)/.test(t) || /\brequire\(/.test(t);
  const def =
    !imp &&
    (new RegExp(`\\b(function\\*?|class|interface|type|enum|const|let|var|def|func|fn|struct)\\s+${w}\\b`).test(t) ||
      new RegExp(`^(export\\s+)?(public\\s+|private\\s+|protected\\s+|static\\s+|async\\s+|readonly\\s+)*${w}\\s*[(<:?]`).test(t));
  const write = !def && !imp && new RegExp(`\\b${w}\\s*(=(?![=>])|\\+=|-=|\\+\\+|--)`).test(t);
  return { def, imp, write };
}

