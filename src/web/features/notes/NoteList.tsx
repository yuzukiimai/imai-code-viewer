// サイドバーの「メモ」タブ。すべてのメモを、未解決・解決済み・すべてで絞って並べる。押すとその行へ移る。
import { matchResolved, ResolvedFilter, useResolvedFilter } from "../../components/ResolvedFilter.tsx";
import { focusCard } from "../../lib/focus-card.ts";
import { useWorkspace } from "../workspace/context.ts";
import { notePlace } from "./NoteView.tsx";

export function NoteList() {
  const ws = useWorkspace();
  const [filter, setFilter] = useResolvedFilter("icv.noteFilter");
  const items = ws.notes.filter((n) => matchResolved(filter, n)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <div class="thread-list">
      {/* メモが 1 つも無ければ、絞り込みは出さない */}
      {ws.notes.length > 0 && <ResolvedFilter value={filter} items={ws.notes} onChange={setFilter} />}
      {items.length === 0 && <p class="empty">{!ws.notes.length ? "まだメモはありません。行番号か「+」から書けます" : filter === "resolved" ? "解決済みのメモはありません" : "未解決のメモはありません"}</p>}
      <ul>
        {items.map((n) => (
          <li key={n.id}>
            <button
              class={`thread-item ${n.resolved ? "resolved" : ""}`}
              onClick={() => (ws.openFile(n.path, { start: n.startLine, end: n.endLine }), focusCard(n.id))}
            >
              <code>
                <span class="scope note">メモ</span>
                {notePlace(n)}
              </code>
              <span class="q">
                {n.resolved ? "✓ " : ""}
                {n.text}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
