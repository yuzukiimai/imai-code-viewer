// ファイルの見出しの変換のボタン（JS にする・やさしく・JS＋やさしく）。結果は右のペインのタブに出す（ConvertView）。
// 両方かけたいときのために、別々のボタンにしている。
import { CONVERT_SHORT, convertKey, convertKindsFor } from "../../../shared/convert.ts";
import type { ConvertKind } from "../../../shared/types.ts";
import { OPEN_KEY_BESIDE_EVENT } from "../workspace/panes.ts";

const TITLE: Record<ConvertKind, string> = {
  js: "型を消して、ふつうの JavaScript にしたものを右に出す（AI は使わない。すぐ出る）",
  easy: "?? ?. 三項演算子・分割代入などを、if や代入の基礎の文法に書き直したものを右に出す（Claude が書き直す。ルールは rules/easy.md）",
  both: "JavaScript にしてから、やさしい書き方に書き直したものを右に出す（JavaScript にするのは AI なし、書き直すのは Claude）",
};

export function ConvertButtons({ path }: { path: string }) {
  const kinds = convertKindsFor(path);
  if (!kinds.length) return null;
  const go = (kind: ConvertKind) => dispatchEvent(new CustomEvent(OPEN_KEY_BESIDE_EVENT, { detail: `map:${convertKey(kind, path)}` }));
  return (
    <>
      {kinds.map((k) => (
        <button key={k} class="link" title={TITLE[k]} onClick={() => go(k)}>
          {k === "js" ? "JS にする" : CONVERT_SHORT[k]}
        </button>
      ))}
    </>
  );
}
