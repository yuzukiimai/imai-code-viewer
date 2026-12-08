// コードが変わったときの知らせ。
// moved: 元の行から今の場所に付け直した。outdated: 付けたときのコードが今のファイルに見つからない（付けたときのコードを出す）。
import type { Anchored } from "../../../shared/types.ts";
import { highlight } from "../../lib/highlight.ts";

const range = (s: number, e: number) => (s === e ? `${s}` : `${s}〜${e}`);

export function AnchorNote({ x, kind }: { x: Anchored; kind: "質問" | "メモ" }) {
  const a = x.anchor;
  if (!a || a.state === "ok") return null;
  const path = x.path ?? "";
  if (a.state === "outdated") {
    return (
      <div class="anchor-note outdated">
        <b>⚠ コードが変わりました</b>。この{kind}を付けたときのコードが、今のファイルに見つかりません（元は {a.from?.start ?? x.startLine} 行目あたり）。
        {x.snippet && (
          <>
            付けたときのコード:
            <pre class="anchor-snippet">
              <code dangerouslySetInnerHTML={{ __html: highlight(x.snippet, path).join("\n") }} />
            </pre>
          </>
        )}
      </div>
    );
  }
  const f = a.from;
  if (!f) return <div class="anchor-note moved">コードが変わったので、今の場所に付け直しました</div>;
  const renamed = f.path !== path;
  return (
    <div class="anchor-note moved">
      コードが変わったので、{renamed ? <>ファイル <code>{f.path}</code> の</> : "元の "}
      {range(f.start, f.end)} 行目から、今の場所に付け直しました{renamed ? "（ファイルの名前が変わった）" : ""}
    </div>
  );
}
