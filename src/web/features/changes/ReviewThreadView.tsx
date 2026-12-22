// PR/MR に付いたコメントのスレッド（読むだけ）と、それへの質問。真ん中の「変更」タブと、コードの行の下の両方で使う。
// - 指摘した所のコード（前後の行も）を出す。コードの中では、行が分からないもの（古い・消した行）のときだけ
// - 「この指摘について質問」の答えは、この指摘の下に出す
// 解決済みのものは 1 行にたたむ（付いている質問は、たたまずに出す）。
import { useRef, useState } from "preact/hooks";
import type { ReviewThread } from "../../../shared/types.ts";
import { focusReview } from "../../lib/focus-card.ts";
import { highlight } from "../../lib/highlight.ts";
import { markdownToHtml } from "../../lib/markdown/render.ts";
import { useRichContent } from "../markdown/useRichContent.ts";
import { AskAbout } from "../threads/AskAbout.tsx";
import { ThreadView } from "../threads/ThreadView.tsx";
import { useAnnotationsShown } from "../viewer/preferences.ts";
import { useWorkspace, type WorkspaceCtx } from "../workspace/context.ts";
import { reviewLabel, reviewLineLabel, reviewLines, reviewPlace, reviewText } from "./review-place.ts";

const when = (s: string) => (s ? new Date(s).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "");

/** 指摘のあるファイルを、このアプリで開けるか（消したファイルも、変わる前の中身を開ける） */
export const canOpenReview = (ws: WorkspaceCtx, t: ReviewThread) => !!t.path && (ws.fileSet.has(t.path) || ws.changedFiles.get(t.path)?.status === "deleted");

/** コードの、指摘の付いている所を開く。行が分からなければファイルの上（指摘はそこに出る） */
export function openReview(ws: WorkspaceCtx, t: ReviewThread) {
  if (!t.path) return;
  ws.openFile(t.path, reviewLines(t, !ws.fileSet.has(t.path)) ?? { start: 1, end: 1 });
}

/** 指摘した所のコード。指摘の付いた行に印を付ける */
function Excerpt({ t }: { t: ReviewThread }) {
  const x = t.excerpt;
  if (!x) return t.snippet != null ? <pre class="review-snippet">{t.snippet}</pre> : null;
  const html = highlight(x.lines.join("\n"), t.path ?? "");
  return (
    <pre class="review-snippet code-lines">
      {x.lines.map((_, i) => {
        const n = x.start + i;
        return (
          <div key={n} class={n >= x.from && n <= x.to ? `hit ${t.side === "old" ? "old" : ""}` : ""}>
            <span class="ln">{n}</span>
            <code dangerouslySetInnerHTML={{ __html: html[i] || " " }} />
          </div>
        );
      })}
    </pre>
  );
}

/** showPlace: 場所とコードも出す（「変更」タブ）。コードの行の下では出さない */
export function ReviewThreadView({ thread: t, showPlace }: { thread: ReviewThread; showPlace?: boolean }) {
  const ws = useWorkspace();
  const [open, setOpen] = useState(false);
  const [shown] = useAnnotationsShown();
  const bodyRef = useRef<HTMLDivElement>(null);
  const onClick = useRichContent(bodyRef, [t.notes, t.excerpt, open]);
  // コメントの中のパスは、リポジトリのルートからのものとして読む。画像は外のサイトのものなので読み込まない
  const md = (s: string) => markdownToHtml(s, { dir: "", isFile: (p) => ws.fileSet.has(p), isDir: (p) => ws.dirSet.has(p) });
  const first = t.notes[0];
  const canJump = canOpenReview(ws, t);
  const collapsed = t.resolved && !open;
  // コードの中では、上の帯の「質問・メモ」をオフにしていたら、質問は出さない（指摘は出す）
  const questions = showPlace || shown ? (ws.reviewQuestions.get(t.id) ?? []) : [];
  const jump = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
    openReview(ws, t);
    focusReview(t.id);
  };

  return (
    <div class="review-box">
      {collapsed ? (
        <div class="thread review resolved collapsed" data-review={t.id} onClick={() => setOpen(true)}>
          <span class="ok">✓ 解決済み</span> {showPlace && <code>{reviewPlace(t)}</code>} {first?.author}: {first?.body.slice(0, 80)}
        </div>
      ) : (
        <div class={`thread review ${t.resolved ? "resolved" : ""}`} data-review={t.id} ref={bodyRef} onClick={onClick}>
          <div class="thread-head">
            {showPlace ? (
              <>
                <code class="review-path">{reviewPlace(t)}</code>
                {canJump && (
                  <button class="mini" onClick={jump} title={reviewLines(t, !ws.fileSet.has(t.path!)) ? "コードの、この指摘の付いている所を開く" : "ファイルを開く（この指摘はファイルの上に出る）"}>
                    コードで見る ▸
                  </button>
                )}
              </>
            ) : (
              <span class="review-label">レビューの指摘{t.path ? ` · ${reviewLineLabel(t)}` : ""}</span>
            )}
            {t.path && !t.line && showPlace && <span class="note-state">ファイル全体への指摘</span>}
            {t.side === "old" && <span class="note-state">変わる前の、消した行への指摘</span>}
            {t.movedFrom && <span class="note-state">書いたときは {t.movedFrom} 行目（コードが動いたので付け直しました）</span>}
            {t.outdated && (
              <span class="note-state warn" title="指摘のあとに、その行のコードが変わった">
                指摘のあとにコードが変わりました{t.near ? `（今の ${t.near} 行目あたり）` : ""}
              </span>
            )}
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
          {(showPlace || t.outdated || t.side === "old") && <Excerpt t={t} />}
          {t.notes.map((n, i) => (
            <div class="msg review-note" key={i}>
              <div class="sub">
                {n.author} · {when(n.at)}
              </div>
              <div class="md" dangerouslySetInnerHTML={{ __html: md(n.body) }} />
            </div>
          ))}
        </div>
      )}
      {(questions.length > 0 || !collapsed) && (
        <div class="review-questions">
          {questions.map((q) => (
            <ThreadView key={q.id} thread={q} head="この指摘への質問" />
          ))}
          {!collapsed && <AskAbout page="changes" button="この指摘について質問" label={reviewLabel(t)} file={t.path} review={t.id} text={reviewText(t)} />}
        </div>
      )}
    </div>
  );
}

/** ファイルの行の下に出す、未解決の指摘の一覧（何行目に・だれが・何を）。押すと、コードのその所を開く */
export function ReviewPlaces({ path }: { path: string }) {
  const ws = useWorkspace();
  const xs = (ws.review?.threads ?? []).filter((t) => t.path === path && !t.resolved).sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
  if (!xs.length) return null;
  return (
    <ul class="review-places">
      {xs.map((t) => (
        <li key={t.id}>
          <button
            title="コードの、この指摘の付いている所を開く"
            onClick={() => {
              openReview(ws, t);
              focusReview(t.id);
            }}
          >
            <b>{reviewLineLabel(t)}</b> {t.notes[0]?.author}: {t.notes[0]?.body.replace(/\s+/g, " ").slice(0, 100)}
          </button>
        </li>
      ))}
    </ul>
  );
}
