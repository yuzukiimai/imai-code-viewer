// 画面が見えている間だけ、SSE（サーバーからの知らせ）をつなぐ。
// ブラウザは、同じ相手へのつなぎを 6 本までしか持てない。このアプリのタブを何枚も開くと、
// 開きっぱなしの SSE だけで 6 本に届き、ほかの呼び出しが待たされて画面が固まる。
// そこで、裏に回った（見えていない）タブは SSE を切り、見えたらつなぎ直す。
// つなぎ直したときは、切っている間の知らせを受けていないので、onResume で読み直してもらう。

/** SSE をつなぐ。返した関数で、つなぎを切って見張りもやめる */
export function openWhileVisible(url: string, onMessage: (e: MessageEvent<string>) => void, onResume?: () => void): () => void {
  let es: EventSource | null = null;
  let missed = false;
  const open = () => {
    if (es) return;
    es = new EventSource(url);
    es.onmessage = onMessage;
    if (missed) {
      missed = false;
      onResume?.();
    }
  };
  const close = () => {
    if (!es) return;
    es.close();
    es = null;
    missed = true;
  };
  const onVisibility = () => (document.hidden ? close() : open());
  if (document.hidden) missed = true;
  else open();
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    document.removeEventListener("visibilitychange", onVisibility);
    es?.close();
    es = null;
  };
}
