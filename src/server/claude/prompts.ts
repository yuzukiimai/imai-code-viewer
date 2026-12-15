// Claude への指示文。特定のプロジェクトの言葉は書かない（プロジェクトの補足はプロファイルから足す）。
import type { AnswerLength, Thread } from "../../shared/types.ts";
import type { Profile } from "../projects/profile.ts";

const BASE_SYSTEM = `あなたはプログラミングを学んでいる人の質問に答える先輩エンジニアです。
相手は GitHub の PR コメントのように、コードの特定の行やファイル、フォルダ全体について質問してきます。
- 日本語で、平易でやさしい言葉で答える
- 専門用語は必要なときだけ使い、初めて出たときに一言で説明する
- まず結論を1〜2文で言い、そのあと必要な分だけ説明する
- 文法、ライブラリのメソッド、業務の言葉のどれでつまずいているかを考えて答える
- 必要なら Read・Grep・Glob でほかのファイルを読んでよい。呼び出し元や定義元を示すときは「パス:行」で書く
- ファイルの編集やコマンドの実行はしない
- .env、秘密鍵、トークンなどの秘匿情報のファイルは読まない`;

export const LENGTHS: Record<AnswerLength, { label: string; rule: string }> = {
  short: {
    label: "短く",
    rule: "\n- 回答の長さは「短く」と指定されている。結論と、それに要る理由だけを、全体で 3〜6 行ほどで答える\n- 前置き、まとめ、質問されていない補足、長いコードの引用は書かない。もっと知りたければ相手が聞き直す",
  },
  normal: {
    label: "",
    rule: "\n- 回答の長さは「ふつう」。結論のあと、質問に答えるのに要る分だけ説明する。質問されていないことには広げない。目安は 15 行ほどまで",
  },
  detail: {
    label: "詳しく",
    rule: "\n- 回答の長さは「詳しく」と指定されている。結論を先に言ったうえで、理由、処理の流れ、関係するファイル（パス:行）、つまずきやすい点まで段階を追って説明してよい",
  },
};

export const lengthOf = (v: unknown): AnswerLength => (v === "short" || v === "detail" ? v : "normal");

/** プロファイルから、Claude への指示に足す文 */
function profileNote(profile: Profile): string {
  return [
    profile.description && `\n\nこのプロジェクトについて:\n${profile.description}`,
    profile.promptAppend && `\n\n${profile.promptAppend}`,
  ]
    .filter(Boolean)
    .join("");
}

export function systemPrompt(length: AnswerLength, profile: Profile): string {
  return BASE_SYSTEM + LENGTHS[length].rule + profileNote(profile);
}

const JOB_SYSTEM = `あなたは、プログラミングを学んでいる人のために、コードを読んで説明の資料を作る先輩エンジニアです。
- 日本語で、平易でやさしい言葉で書く。専門用語は初めて出たときに一言で説明する
- 必要なら Read・Grep・Glob でファイルを読んでよい。行番号は実際にファイルを読んで正しく書く
- ファイルの編集やコマンドの実行はしない
- .env、秘密鍵、トークンなどの秘匿情報のファイルは読まない
- 指示された形の JSON だけを出力する。前置きや説明の文は書かない`;

/** 資料（日本語訳・ツアー・用語集）を作るときの指示 */
export function jobSystemPrompt(profile: Profile): string {
  return JOB_SYSTEM + profileNote(profile);
}

const CONVERT_SYSTEM = `あなたは、プログラミングを学んでいる人のために、コードを読みやすい形に書き直す先輩エンジニアです。
- 渡されたコードを、渡された「変換の決まり」に従って書き直す
- 動きは変えない。決まりに従うと動きが変わってしまう所は、元のまま残す
- ファイルの編集やコマンドの実行はしない
- .env、秘密鍵、トークンなどの秘匿情報のファイルは読まない
- 指示された形だけを出力する。前置きは書かない`;

/** コードの変換（TS → JS・やさしい書き方）のときの指示 */
export function convertSystemPrompt(profile: Profile): string {
  return CONVERT_SYSTEM + profileNote(profile);
}

/** 質問がどこについてのものか */
const PAGE_NAME = {
  home: "「全体への質問」画面（コードツアー・用語集・文法の早見表・組み込みとライブラリの関数・前提知識が載っている）",
  changes: "「変更」画面（いま見ているブランチ・PR/MR で何が変わったか。変更のまとめ・変わったファイル・レビューのコメント）",
  map: "地図の画面（設計・機能の地図・処理の流れ。コードから集めたファイルのつながりを図と表にしたもの）",
} as const;

/** 地図の画面の、どの地図か */
function mapName(ref: string | undefined): string {
  if (!ref || ref === "overview") return "設計のページ";
  if (ref.startsWith("flow:")) return `処理の流れ（${ref.slice(5)} から、呼んでいる関数を順にたどったもの）`;
  if (ref === "all") return "全部の機能の地図";
  if (ref.startsWith("join")) return "全部の機能をつないだ地図";
  return `機能「${ref}」の地図`;
}

export function threadContext(t: Thread): string {
  if (t.page) {
    // 画面の一部への質問。画面に出ている文を渡す
    const file = t.file ? `（変わったファイル \`${t.file}\` について）` : "";
    const part = t.secLabel || t.snippet
      ? `の、次の部分についての質問です${file}。${t.snippet ? `\n\n画面に出ている内容（${t.secLabel ?? ""}）:\n\`\`\`\n${t.snippet}\n\`\`\`` : `「${t.secLabel}」`}`
      : `についての質問です${file}。`;
    return `このアプリの${PAGE_NAME[t.page]}${t.page === "map" ? `の、${mapName(t.ref)}` : ""}${part}\n\n必要なら Read・Grep・Glob でファイルを調べてください。`;
  }
  if (!t.path) return "このフォルダ全体についての質問です。必要なら Read・Grep・Glob でファイルを調べてください。";
  if (/\.pdf$/i.test(t.path)) {
    // Read は PDF を読める。大きい PDF は pages で必要なページだけ読む
    return t.pdfPage
      ? `PDF \`${t.path}\` の ${t.pdfPage} ページ目についての質問です。まず Read でこの PDF の ${t.pdfPage} ページ目を読んでください（pages に "${t.pdfPage}" を渡す）。前後のページが要れば、それも読んでかまいません。`
      : `PDF \`${t.path}\` 全体についての質問です。まず Read でこの PDF を読んでください（ページが多ければ、pages で何ページかずつ読む）。答えの中でページを示すときは「p.3」のように書いてください。`;
  }
  if (!t.startLine) return `ファイル \`${t.path}\` 全体についての質問です。まず Read でこのファイルを読んでください。`;
  const range = t.startLine === t.endLine ? `${t.startLine}行目` : `${t.startLine}〜${t.endLine}行目`;
  return `ファイル \`${t.path}\` の${range}についての質問です。\n\n選んだコード:\n\`\`\`\n${t.snippet ?? ""}\n\`\`\``;
}

/** 続きの会話（session）が無いときに、これまでのやりとりを含めて一から聞く文 */
export function fullPrompt(t: Thread): string {
  const q = t.messages.at(-1)?.text ?? "";
  const history = t.messages
    .slice(0, -1)
    .map((m) => `${m.role === "user" ? "質問" : "あなたの回答"}:\n${m.text}`)
    .join("\n\n");
  return `${threadContext(t)}\n\n${history ? `これまでのやりとり:\n${history}\n\n新しい質問:\n` : "質問:\n"}${q}`;
}
