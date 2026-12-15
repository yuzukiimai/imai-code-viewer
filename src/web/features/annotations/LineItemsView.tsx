// 行（かたまり）の下に、そこに付いたメモと質問を並べる。メモを先に出す。上の帯の「質問・メモ オフ」なら出さない。
import { NoteView } from "../notes/NoteView.tsx";
import { ThreadView } from "../threads/ThreadView.tsx";
import { useAnnotationsShown } from "../viewer/preferences.ts";
import type { LineItems } from "./group.ts";

export function LineItemsView({ items }: { items: LineItems | undefined }) {
  // 上の帯の「質問・メモ」をオフにしていたら出さない
  const [shown] = useAnnotationsShown();
  if (!items || !shown) return null;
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
