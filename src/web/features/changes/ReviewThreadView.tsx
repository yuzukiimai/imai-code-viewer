// PR/MR に付いたコメントのスレッド（読むだけ）。左の「変更」タブと、コードの行の下の両方で使う。
// 解決済みのものは 1 行にたたむ。
import { AskAbout } from "../threads/AskAbout.tsx";
import { useRef, useState } from "preact/hooks";
import type { ReviewThread } from "../../../shared/types.ts";
import { markdownToHtml } from "../../lib/markdown/render.ts";
import { useRichContent } from "../markdown/useRichContent.ts";
import { useWorkspace } from "../workspace/context.ts";

export function reviewPlace(t: ReviewThread): string {
  if (!t.path) return "全体へのコメント";
  if (!t.line) return `${t.path}（ファイル）`;
  return `${t.path}:${t.line}`;
}

const when = (s: string) => (s ? new Date(s).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "");

export function ReviewThreadView({ thread: t, showPlace }: { thread: ReviewThread; showPlace?: boolean }) {
  const ws = useWorkspace();
  const [open, setOpen] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const onClick = useRichContent(bodyRef, [t.notes.length, open]);
  // コメントの中のパスは、リポジトリのルートからのものとして読む。画像は外のサイトのものなので読み込まない
  const md = (s: string) => markdownToHtml(s, { dir: "", isFile: (p) => ws.fileSet.has(p), isDir: (p) => ws.dirSet.has(p) });
  const first = t.notes[0];
  // 今のコードに行があればその行を、無ければ（消した行・古いコード・ファイル全体）ファイルの 1 行目を開く（指摘はファイルの上に出る）
  const canJump = !!t.path && ws.fileSet.has(t.path);
  const inline = !!t.line && !t.outdated && t.side !== "old";

  if (t.resolved && !open) {
    return (
      <div class="thread review resolved collapsed" data-review={t.id} onClick={() => setOpen(true)}>
        <span class="ok">✓ 解決済み</span> {showPlace && <code>{reviewPlace(t)}</code>} {first?.author}: {first?.body.slice(0, 80)}
      </div>
    );
  }

  return (
    <div class={`thread review ${t.resolved ? "resolved" : ""}`} data-review={t.id} ref={bodyRef} onClick={onClick}>
      <div class="thread-head">
        {showPlace &&
          (canJump ? (
            <a
              href="#"
              onClick={(e) => {
                e.preventDefault();
                ws.openFile(t.path!, inline ? { start: t.line!, end: t.line! } : { start: 1, end: 1 });
              }}
              title={inline ? "開く" : "ファイルを開く（この指摘はファイルの上に出る）"}
            >
              <code>{reviewPlace(t)}</code>
            </a>
          ) : (
            <code>{reviewPlace(t)}</code>
          ))}
        {t.path && !t.line && <span class="note-state">ファイル全体への指摘</span>}
        {t.side === "old" && <span class="note-state">消した行（変わる前の {t.line} 行目）への指摘</span>}
        {t.movedFrom && <span class="note-state">書いたときは {t.movedFrom} 行目（コードが動いたので付け直しました）</span>}
        {t.outdated && <span class="note-state warn" title="指摘のあとにコードが変わり、今の行が分かりません">古いコードへの指摘</span>}
        {t.resolved ? <span class="ok">✓ 解決済み</span> : <span class="note-state">{t.resolvable ? "未解決" : "コメント"}</span>}
        <span class="spacer" />
        {t.resolved && (
          <button class="link" onClick={() => setOpen(false)}>
            たたむ
          </button>
        )}
        {t.url && (
          <a href={t.url} target="_blank" rel="noreferrer" title="ホスト（GitHub・GitLab）で開く">
            開く ↗
          </a>
        )}
      </div>
      {t.snippet != null && (t.outdated || t.side === "old") && <pre class="review-snippet">{t.snippet}</pre>}
      {t.notes.map((n, i) => (
        <div class="msg review-note" key={i}>
          <div class="sub">
            {n.author} · {when(n.at)}
          </div>
          <div class="md" dangerouslySetInnerHTML={{ __html: md(n.body) }} />
        </div>
      ))}
      <AskAbout
        page="changes"
        button="この指摘について質問"
        label={`レビューの指摘（${reviewPlace(t)}）`}
        file={t.path}
        text={[t.snippet ? `指摘した行のコード:\n${t.snippet}` : "", ...t.notes.map((n) => `${n.author}: ${n.body}`)].filter(Boolean).join("\n\n")}
      />
    </div>
  );
}
