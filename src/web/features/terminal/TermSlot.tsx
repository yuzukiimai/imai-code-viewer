// ターミナルを置く場所。1 つのターミナルの中身（xterm）は 1 つの入れ物（host）に描き、ここへ差し込む。
// ペインを移す・分ける・下の欄に移すときも作り直さない（画面と出力が残る）。xterm.js は読み込まない（TerminalDock.tsx が読む）
import { useLayoutEffect, useRef } from "preact/hooks";

const hosts = new Map<string, HTMLElement>();
export function hostOf(id: string) {
  let h = hosts.get(id);
  if (!h) hosts.set(id, (h = Object.assign(document.createElement("div"), { className: "term-host" })));
  return h;
}
export const dropHost = (id: string) => void hosts.delete(id);

export function TermSlot({ id }: { id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const host = hostOf(id);
    el.appendChild(host);
    return () => {
      if (host.parentNode === el) host.remove();
    };
  }, [id]);
  return <div class="term-slot" ref={ref} />;
}
