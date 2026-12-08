// 行（かたまり）の下に、そこに付いたメモと質問を並べる。メモを先に出す。
import { NoteView } from "../notes/NoteView.tsx";
import { ThreadView } from "../threads/ThreadView.tsx";
import type { LineItems } from "./group.ts";

export function LineItemsView({ items }: { items: LineItems | undefined }) {
  if (!items) return null;
  return (
    <>
      {items.notes.map((n) => (
        <div class="inline-block" key={n.id}>
          <NoteView note={n} />
        </div>
      ))}
      {items.threads.map((t) => (
        <div class="inline-block" key={t.id}>
          <ThreadView thread={t} />
        </div>
      ))}
    </>
  );
}
