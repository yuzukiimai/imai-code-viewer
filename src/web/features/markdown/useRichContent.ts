// Markdown から作った HTML を出す所で使う。
// - マーメイドの図を描く
// - terms: true なら、中の .md（Markdown から作った HTML。Preact が中を描かないもの）の言葉を、前提知識・用語集へのリンクにする（lib/term-links.ts）
// - リンクのクリックを受ける処理を返す（ファイルはこのアプリの中で開く、フォルダは左のツリーで見せる、
//   #見出し はその見出しへ移って光らせる）
//   使い方: const onClick = useRichContent(ref, [中身が変わる値]); <div ref={ref} onClick={onClick}>
//   要素に直接付けるのは、たたんであったスレッドのように、あとから中身ができる所でも効くようにするため
import type { RefObject } from "preact";
import { useEffect } from "preact/hooks";
import { revealDir } from "../../lib/handoff.ts";
import { linkTerms } from "../../lib/term-links.ts";
import { useWorkspace } from "../workspace/context.ts";
import { renderMermaidIn } from "./mermaid.ts";

export function useRichContent(ref: RefObject<HTMLElement | null>, deps: unknown[], opts: { terms?: boolean } = {}): (e: MouseEvent) => void {
  const ws = useWorkspace();

  // 中身が変わるたびに、まだ描いていない図を描く
  useEffect(() => {
    if (ref.current) renderMermaidIn(ref.current);
  }, deps);
  useEffect(() => {
    const root = ref.current;
    if (!root || !opts.terms) return;
    // Preact が中を描く所（ボタンや文字）を書き換えると描き直しが狂うので、innerHTML で作った .md の中だけ
    for (const el of [...(root.matches(".md") ? [root] : []), ...root.querySelectorAll<HTMLElement>(".md")]) linkTerms(el, ws.termIndex);
  }, [...deps, ws.termIndex]);

  return (e: MouseEvent) => {
    // 入れ子（プレビューの中のスレッドなど）では、内側ですでに受けていれば何もしない
    if (e.defaultPrevented) return;
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a.file-link, a.anchor-link, a.dir-link");
    if (!a) return;
    e.preventDefault();
    if (a.classList.contains("dir-link")) return revealDir(a.dataset.dir ?? "");
    if (a.classList.contains("anchor-link")) {
      const t = ref.current?.querySelector<HTMLElement>(`[id="${CSS.escape(a.dataset.anchor ?? "")}"]`);
      if (!t) return ws.nav.say("リンク先の見出しが見つかりません");
      t.scrollIntoView({ block: "start", behavior: "smooth" });
      t.animate([{ background: "#bd93f944" }, { background: "transparent" }], 1600);
      return;
    }
    const line = Number(a.dataset.line);
    ws.openFile(a.dataset.path!, line ? { start: line, end: Number(a.dataset.end) || line } : null);
  };
}
