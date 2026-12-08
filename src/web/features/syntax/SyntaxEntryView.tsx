// 文法の辞書の 1 項目を出す。ホバーと早見表の両方で使う。
// 見出し・言語の印・どういうものか、を出し、「いつ使う」「使わずに書くと」「例」「注意」はたたんでおく（open で開く）。
import { highlight } from "../../lib/highlight.ts";
import type { SyntaxEntry } from "../../lib/syntax/dictionary.ts";
import type { KeyInfo, OtherSyntax } from "../../lib/syntax/other-resolve.ts";

function Code({ src, file }: { src: string; file: string }) {
  return <pre class="syn-code" dangerouslySetInnerHTML={{ __html: highlight(src, file).join("\n") }} />;
}

/** 欄だけの形（TS 以外の言語の辞書もこの形） */
type EntryFields = Pick<SyntaxEntry, "why" | "equiv" | "example" | "note">;

/** file は例を色付けするときのファイル名（拡張子で言語を決める） */
export function SyntaxEntryBody({ e, file = "x.tsx" }: { e: EntryFields; file?: string }) {
  return (
    <div class="syn-body">
      {e.why && (
        <>
          <h5>いつ使う</h5>
          <p>{e.why}</p>
        </>
      )}
      {e.equiv && (
        <>
          <h5>使わずに書くと</h5>
          <Code src={e.equiv} file={file} />
        </>
      )}
      {e.example && (
        <>
          <h5>例</h5>
          <Code src={e.example} file={file} />
        </>
      )}
      {e.note && (
        <>
          <h5>注意</h5>
          <p>{e.note}</p>
        </>
      )}
    </div>
  );
}

export function LangBadge({ e }: { e: SyntaxEntry }) {
  return <small class={`badge syn-lang lang-${e.lang === "JS・TS" ? "both" : e.lang.toLowerCase()}`}>{e.lang}</small>;
}

/** ホバーに出す形（説明と、たためる詳しい部分） */
export function SyntaxEntryHover({ e }: { e: SyntaxEntry }) {
  return (
    <div class="syn-hover">
      <div class="syn-title">
        <strong>{e.title}</strong> <LangBadge e={e} />
      </div>
      <p>{e.desc}</p>
      {(e.why || e.equiv || e.example || e.note) && (
        <details>
          <summary>くわしく</summary>
          <SyntaxEntryBody e={e} />
        </details>
      )}
    </div>
  );
}

/** TS 以外のファイルの書き方の解説を、ホバーに出す形（「この行の命令」「〜の値」も添える） */
export function OtherSyntaxHover({ e, file }: { e: OtherSyntax; file: string }) {
  return (
    <div class="syn-hover">
      <div class="syn-title">
        <span class="badge syn-badge">文法</span> {e.ofLine && "この行の命令: "}
        {e.valueOf && `${e.valueOf} の値 ・ `}
        <strong>{e.title}</strong>
        {e.group && <small class="sub"> {e.group}</small>}
      </div>
      <p>{e.desc}</p>
      {(e.why || e.equiv || e.example || e.note) && (
        <details>
          <summary>くわしく</summary>
          <SyntaxEntryBody e={e} file={file} />
        </details>
      )}
      {e.snippet && (
        <small class="sub">
          この部分: <code>{e.snippet}</code>
        </small>
      )}
    </div>
  );
}

/** YAML・JSON・TOML のキーの場所と、ファイルの中の説明（キーの上や後ろのコメント）。 */
export function KeyInfoHover({ k, alone }: { k: KeyInfo; alone: boolean }) {
  const path = <code class="kpath">{k.path.join(" › ")}</code>;
  return (
    <div class="hover-key">
      <div>
        {k.value ? (
          <>
            <span class="badge">値</span> キー {path}（{k.keyLine} 行目）に入れている値。下はそのキーの説明
          </>
        ) : (
          <>
            <span class="badge">キー</span> {path}
          </>
        )}
      </div>
      {k.comments.length > 0 ? (
        <div class="key-comments">
          <b>ファイルの中の説明</b>
          {k.comments.map((c) => (
            <p key={c}>{c}</p>
          ))}
        </div>
      ) : (
        alone && (
          <small class="sub">
            このキーの説明は、辞書にもファイルの中にもありません。下の「Claude にくわしく聞く」で聞くか、上の「日本語」で日本語訳を作ると、ここにも意味が出ます。
          </small>
        )
      )}
    </div>
  );
}
