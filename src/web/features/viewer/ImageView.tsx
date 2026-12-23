// 画像のファイルを開いたとき。画像をそのまま出し、下に大きさ（縦横のピクセル数）を出す。
import { useEffect, useState } from "preact/hooks";
import { api } from "../../api/client.ts";
import { FileIcon } from "../files/FileIcon.tsx";
import { useWorkspace } from "../workspace/context.ts";
import { useFileVersion } from "../workspace/useFileVersion.ts";

export const IMAGE_RE = /\.(png|jpe?g|gif|webp)$/i;

export function ImageView({ path }: { path: string }) {
  const ws = useWorkspace();
  const [size, setSize] = useState("");
  const [error, setError] = useState(false);
  const version = useFileVersion(path);
  // 書いている途中などで読めなかったときも、変わったらもう一度読む
  useEffect(() => setError(false), [path, version]);
  return (
    <div class="code">
      <div class="code-head">
        <FileIcon path={path} />
        <code class="code-path">{path}</code>
      </div>
      <div class="image-view">
        {!error && (
          <img
            src={`${api.rawUrl(ws.id, path)}&v=${version}`}
            alt={path.split("/").at(-1)}
            onLoad={(e) => setSize(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight} ピクセル`)}
            onError={() => setError(true)}
          />
        )}
        {/* 下の文字（読み込み中 → 大きさ、読めなければわけ） */}
        <small class={error ? "error" : "sub"}>{error ? "画像を読めませんでした（git で管理していないか、手元で消したファイルです）" : size || "読み込み中…"}</small>
      </div>
    </div>
  );
}
