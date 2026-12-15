// PDF のファイルを開いたとき。ブラウザの PDF ビューアで、そのまま出す（ページ送り・拡大・検索はビューアのもの）。
import { api } from "../../api/client.ts";
import { FileIcon } from "../files/FileIcon.tsx";
import { useWorkspace } from "../workspace/context.ts";

export const PDF_RE = /\.pdf$/i;

export function PdfView({ path }: { path: string }) {
  const ws = useWorkspace();
  const url = `${api.rawUrl(ws.id, path)}&v=${ws.filesVersion}`;
  return (
    <div class="code pdf-wrap">
      <div class="code-head">
        <FileIcon path={path} />
        <code class="code-path">{path}</code>
        <a class="pdf-open sub" href={url} target="_blank" rel="noopener" title="ブラウザの別のタブで開く">
          別のタブで開く ↗
        </a>
      </div>
      <iframe class="pdf-view" src={url} title={path} />
    </div>
  );
}
