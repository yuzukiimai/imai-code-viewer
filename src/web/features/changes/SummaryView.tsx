// 「変更」タブの「まとめ」。押したときだけ Claude に、変更のまとめ（何をする変更か・主な変更・読む順番・気をつける所）を作らせる。
// 変更が変わったあとは「古い」と出す。作り直すかどうかは人が決める（Claude の使用量があるため）。
import { AskAbout } from "../threads/AskAbout.tsx";
import { useRef, useState } from "preact/hooks";
import { api } from "../../api/client.ts";
import { markdownToHtml, renderInline } from "../../lib/markdown/render.ts";
import { ModelSelect, useJobModel } from "../learn/ModelSelect.tsx";
import { useRichContent } from "../markdown/useRichContent.ts";
import { useWorkspace } from "../workspace/context.ts";

export function SummaryView() {
  const ws = useWorkspace();
  const s = ws.changeSummary;
  const [model, setModel] = useJobModel();
  const [error, setError] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const onClick = useRichContent(ref, [s]);
  const link = { dir: "", isFile: (p: string) => ws.fileSet.has(p), isDir: (p: string) => ws.dirSet.has(p) };
  const inline = (t: string) => ({ __html: renderInline(t, link) });

  const start = () => {
    setError("");
    api.startChangeSummary(ws.id, model).catch((e) => setError(e.message));
  };
  const pending = s.status === "pending";

  return (
    <div class="chg-summary" ref={ref} onClick={onClick}>
      <div class="chg-summary-form">
        <ModelSelect value={model} onChange={setModel} />
        <button class={s.status === "done" ? "" : "primary"} disabled={pending} onClick={start}>
          {pending ? "まとめています…" : s.status === "done" ? "作り直す" : "Claude にまとめてもらう"}
        </button>
      </div>
      {s.status === "none" && <p class="sub">この変更が何をするものか、どの順に読めばよいかを、Claude が差分を読んでまとめます（数分かかります）。</p>}
      {pending && <p class="sub">差分を読んでいます。数分かかることがあります。</p>}
      {error && <p class="error">{error}</p>}
      {s.error && <p class="error">{s.error}</p>}
      {s.status === "done" && (
        <>
          <p class="sub">
            {s.model} · {s.at ? new Date(s.at).toLocaleString("ja-JP") : ""}
            {s.stale && <span class="warn"> · 作ったあとに変更が変わったので、古いかもしれません</span>}
          </p>
          <div class="md" dangerouslySetInnerHTML={{ __html: markdownToHtml(s.overview ?? "", link) }} />
          {!!s.points?.length && (
            <>
              <h4>主な変更</h4>
              <ul>
                {s.points.map((p, i) => (
                  <li key={i} dangerouslySetInnerHTML={inline(p)} />
                ))}
              </ul>
            </>
          )}
          {!!s.readingOrder?.length && (
            <>
              <h4>読む順番</h4>
              <ol class="chg-order">
                {s.readingOrder.map((e) => (
                  <li key={e.path}>
                    <button class="link" onClick={() => ws.openFile(e.path)} title="開く">
                      <code>{e.path}</code>
                    </button>
                    <div class="sub" dangerouslySetInnerHTML={inline(e.why)} />
                  </li>
                ))}
              </ol>
            </>
          )}
          {!!s.cautions?.length && (
            <>
              <h4>気をつける所</h4>
              <ul>
                {s.cautions.map((p, i) => (
                  <li key={i} dangerouslySetInnerHTML={inline(p)} />
                ))}
              </ul>
            </>
          )}
          <AskAbout
            page="changes"
            button="このまとめについて質問"
            label="変更のまとめ"
            text={[s.overview ?? "", ...(s.points ?? []).map((p) => `- ${p}`), ...(s.readingOrder ?? []).map((e, i) => `${i + 1}. ${e.path}: ${e.why}`), ...(s.cautions ?? []).map((p) => `- ${p}`)].join("\n")}
          />
        </>
      )}
    </div>
  );
}
