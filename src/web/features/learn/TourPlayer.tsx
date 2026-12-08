// 再生中のコードツアーの案内。画面の右下に浮かべ、ステップの説明と「前へ」「次へ」を出す。
// ステップを移ると、そのコードの行を開く（Workspace の playTour がする）。
// 1 つ目の手順の上に、ツアーの概要を出す。下の点を押すと、その手順へ移る。
import { useRef } from "preact/hooks";
import { api } from "../../api/client.ts";
import { markdownToHtml } from "../../lib/markdown/render.ts";
import { useRichContent } from "../markdown/useRichContent.ts";
import { useWorkspace } from "../workspace/context.ts";

export function TourPlayer() {
  const ws = useWorkspace();
  const ref = useRef<HTMLDivElement>(null);
  const play = ws.tourPlay;
  const tour = play && ws.tours.find((t) => t.id === play.id);
  const steps = tour?.steps ?? [];
  const step = play ? steps[play.step] : undefined;
  const onClick = useRichContent(ref, [play?.id, play?.step], { terms: true });
  if (!play || !tour || !step) return null;

  const go = (i: number) => ws.playTour({ id: tour.id, step: i });
  const html = markdownToHtml(step.explanation, { dir: "", isFile: (p) => ws.fileSet.has(p), isDir: (p) => ws.dirSet.has(p), imageUrl: (p) => api.rawUrl(ws.id, p) });
  return (
    <aside class="tour-player" aria-label="コードツアー">
      <div class="tour-player-head">
        <small class="sub">
          {tour.title ?? tour.topic}・{play.step + 1} / {steps.length}
        </small>
        <span class="spacer" />
        <button class="link" title="ツアーを閉じる" onClick={() => ws.playTour(null)}>
          ✕
        </button>
      </div>
      {play.step === 0 && tour.overview && <p class="tour-overview">{tour.overview}</p>}
      <strong>{step.title}</strong>
      <a
        href="#"
        class="tour-place"
        onClick={(e) => (e.preventDefault(), ws.openFile(step.path, { start: step.startLine, end: step.endLine }))}
      >
        {step.path}:{step.startLine}
        {step.endLine !== step.startLine ? `-${step.endLine}` : ""}
      </a>
      <div class="md tour-body" ref={ref} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
      <div class="tour-player-bar">
        <button disabled={play.step === 0} onClick={() => go(play.step - 1)}>
          ← 前へ
        </button>
        <span class="tour-dots">
          {steps.map((s, i) => (
            <button key={i} class={`tour-dot ${i === play.step ? "on" : ""}`} title={`${i + 1}. ${s.title}`} aria-label={`手順 ${i + 1}`} onClick={() => go(i)} />
          ))}
        </span>
        {/* 最後のステップでは「次へ」を押せなくするだけ（閉じるのは右上の ×） */}
        <button class="primary" disabled={play.step >= steps.length - 1} onClick={() => go(play.step + 1)}>
          次へ →
        </button>
      </div>
    </aside>
  );
}
