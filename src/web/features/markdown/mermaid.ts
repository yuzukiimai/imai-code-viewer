// マーメイド（文字で書く図）を描く。
// ライブラリ（約 5MB。public/vendor/mermaid/ に写したもの）は、図が初めて出たときに 1 回だけ読む。
// 図の中のリンクやスクリプトは動かさない（securityLevel: strict）。
// 1 度に 1 つずつ描く（mermaid は同時に描くと崩れることがあるため）。描き終えたら、その要素で icv-mermaid-done を出す。
import { esc } from "../../lib/html.ts";

type MermaidLib = {
  initialize(cfg: Record<string, unknown>): void;
  render(id: string, src: string): Promise<{ svg: string }>;
};

declare global {
  interface Window {
    mermaid?: MermaidLib;
  }
}

const SRC = "/vendor/mermaid/mermaid.min.js";
let lib: Promise<MermaidLib> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let counter = 0;
/** 同じ図を何度も描かないように、元の文字 → 描いた SVG を覚えておく */
const cache = new Map<string, string>();

function loadMermaid(): Promise<MermaidLib> {
  lib ??= new Promise<MermaidLib>((ok, ng) => {
    const s = document.createElement("script");
    s.src = SRC;
    s.onload = () => (window.mermaid ? ok(window.mermaid) : ng(new Error("ライブラリを読めませんでした")));
    s.onerror = () => {
      lib = null;
      ng(new Error(`ライブラリを読めませんでした（${SRC}）`));
    };
    document.head.append(s);
  }).then((m) => {
    const css = getComputedStyle(document.documentElement);
    const v = (name: string) => css.getPropertyValue(name).trim();
    m.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      maxTextSize: 300000,
      theme: "dark",
      fontFamily: getComputedStyle(document.body).fontFamily,
      themeVariables: {
        background: v("--bg"),
        primaryColor: v("--line"),
        primaryTextColor: v("--ink"),
        primaryBorderColor: v("--purple"),
        lineColor: v("--cyan"),
        secondaryColor: v("--bg2"),
        tertiaryColor: v("--bg2"),
      },
    });
    return m;
  });
  return lib;
}

function sourceBox(src: string): string {
  return `<details class="mermaid-src"><summary>元の文字を見る</summary><pre><code>${esc(src)}</code></pre></details>`;
}

/** root の中の、まだ描いていない図をすべて描く */
export function renderMermaidIn(root: HTMLElement): void {
  for (const el of root.querySelectorAll<HTMLElement>(".mermaid-block:not([data-state])")) {
    const src = el.dataset.src ?? "";
    el.dataset.state = "loading";
    const hit = cache.get(src);
    if (hit) {
      el.innerHTML = hit + sourceBox(src);
      el.dataset.state = "done";
      queueMicrotask(() => el.dispatchEvent(new CustomEvent("icv-mermaid-done", { bubbles: true })));
      continue;
    }
    el.innerHTML = `<p class="sub">図を描いています…</p>`;
    queue = queue.then(async () => {
      try {
        const m = await loadMermaid();
        const { svg } = await m.render(`icv-mermaid-${++counter}`, src);
        cache.set(src, svg);
        el.innerHTML = svg + sourceBox(src);
        el.dataset.state = "done";
        el.dispatchEvent(new CustomEvent("icv-mermaid-done", { bubbles: true }));
      } catch (e) {
        el.innerHTML = `<p class="error">図にできませんでした: ${esc(String((e as Error)?.message ?? e).slice(0, 300))}</p><pre><code>${esc(src)}</code></pre>`;
        el.dataset.state = "error";
        // 描けなかったときに mermaid が body に残す、エラーの絵を消す
        document.getElementById(`dicv-mermaid-${counter}`)?.remove();
      }
    });
  }
}
