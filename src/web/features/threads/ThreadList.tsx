// サイドバーの「質問」タブ。すべての質問を、未解決・解決済み・すべてで絞って並べる（選んだものは覚える）。
// どこへの質問か（行・ファイル・全体）と、回答中・エラーを出す。押すと、その質問の札へ移って光らせる。
import type { Thread } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { ConfirmButton } from "../../components/ConfirmButton.tsx";
import { matchResolved, ResolvedFilter, useResolvedFilter } from "../../components/ResolvedFilter.tsx";
import { useWorkspace } from "../workspace/context.ts";
import { reviewQuestionPlace } from "../changes/review-place.ts";
import { threadPlace } from "./ThreadView.tsx";

const scopeOf = (t: Thread) => (reviewQuestionPlace(t) !== null ? "指摘" : t.page === "changes" ? "変更" : t.page === "map" ? "地図" : !t.path ? "全体" : t.pdfPage ? "ページ" : !t.startLine ? "ファイル" : "行");

export function ThreadList({ onPick }: { onPick: (t: Thread) => void }) {
  const ws = useWorkspace();
  const [filter, setFilter] = useResolvedFilter("icv.threadFilter");
  const items = ws.threads.filter((t) => matchResolved(filter, t)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <div class="thread-list">
      {ws.threads.length > 0 && (
        <div class="thread-list-bar">
          <ResolvedFilter value={filter} items={ws.threads} onChange={setFilter} />
          <span class="spacer" />
          <ConfirmButton label="すべて削除" confirmLabel={`${ws.threads.length} 件すべて削除する`} onConfirm={() => api.removeAllThreads(ws.id)} />
        </div>
      )}
      {items.length === 0 && (
        <p class="empty">{!ws.threads.length ? "まだ質問はありません" : filter === "resolved" ? "解決済みの質問はありません" : "未解決の質問はありません"}</p>
      )}
      <ul>
        {items.map((t) => (
          <li key={t.id}>
            <button class={`thread-item ${t.resolved ? "resolved" : ""}`} onClick={() => onPick(t)}>
              <small>
                <span class={`scope scope-${scopeOf(t)}`}>{scopeOf(t)}</span>
                <code>{threadPlace(t)}</code>
                {t.status === "pending" ? <span class="sub">・回答中</span> : t.status === "error" ? <span class="error">・エラー</span> : t.resolved ? <span class="ok">・✓ 解決済み</span> : null}
              </small>
              <span class="q">{t.messages[0]?.text}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
