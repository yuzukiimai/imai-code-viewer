// PDF のファイルを開いたとき。左にブラウザの PDF ビューア（ページ送り・拡大・検索はビューアのもの）、右に質問の欄。
// - 質問は、PDF 全体か、ページを決めて送る。Claude は Read で PDF を読む（Claude Code の Read は PDF を読める）
// - この PDF への質問は、右の欄に新しい順に並ぶ（左の「質問」タブにも出る）
import { api } from "../../api/client.ts";
import { focusCard } from "../../lib/focus-card.ts";
import { useStored } from "../../lib/stored.ts";
import { FileIcon } from "../files/FileIcon.tsx";
import { QuestionForm } from "../threads/QuestionForm.tsx";
import { ThreadView } from "../threads/ThreadView.tsx";
import { useWorkspace } from "../workspace/context.ts";

export const PDF_RE = /\.pdf$/i;

export function PdfView({ path }: { path: string }) {
  const ws = useWorkspace();
  const url = `${api.rawUrl(ws.id, path)}&v=${ws.filesVersion}`;
  /** 質問するページ（空ならこの PDF 全体）。PDF ごとに覚える */
  const [page, setPage] = useStored<string>(`icv.pdfPage.${ws.id}.${path}`, (v) => v ?? "", String);
  const [side, setSide] = useStored<boolean>("icv.pdfAsk", (v) => v !== "0", (v) => (v ? "1" : "0"));
  const threads = ws.threads.filter((t) => t.path === path && !t.page);
  const pageNum = Math.trunc(Number(page));
  const hasPage = page.trim() !== "" && Number.isFinite(pageNum) && pageNum >= 1;
  return (
    <div class="code pdf-wrap">
      <div class="code-head">
        <FileIcon path={path} />
        <code class="code-path">{path}</code>
        <span class="spacer" />
        <a class="pdf-open sub" href={url} target="_blank" rel="noopener" title="ブラウザの別のタブで開く">
          別のタブで開く ↗
        </a>
        <button class="link" onClick={() => setSide(!side)} title="右の質問の欄を出す・隠す">
          {side ? "質問の欄を隠す" : `質問の欄を出す${threads.length ? `（${threads.length}）` : ""}`}
        </button>
      </div>
      <div class="pdf-body">
        <iframe class="pdf-view" src={url} title={path} />
        {side && (
          <aside class="pdf-ask">
            <h3>この PDF に質問する</h3>
            <label class="pdf-page">
              ページ
              <input type="number" min={1} inputMode="numeric" placeholder="全体" value={page} onInput={(e) => setPage(e.currentTarget.value)} />
              <small class="sub">{hasPage ? `${pageNum} ページ目について聞く` : "空なら PDF 全体について聞く"}</small>
            </label>
            <QuestionForm
              models={ws.models}
              draftKey={`pdf:${path}`}
              placeholder={hasPage ? `例: ${pageNum} ページ目の図は何を表している？` : "例: この資料の要点を教えて"}
              onSubmit={async (q, p) => {
                const t = await api.ask(ws.id, { question: q, path, pdfPage: hasPage ? pageNum : undefined, model: p.model, length: p.length });
                focusCard(t.id);
              }}
            />
            <p class="sub pdf-note">Claude が PDF を読んで答えます。大きい PDF は、ページを決めると速く答えられます。</p>
            {[...threads].reverse().map((t) => (
              <ThreadView key={t.id} thread={t} />
            ))}
          </aside>
        )}
      </div>
    </div>
  );
}
