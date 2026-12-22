// 左の「変更」タブ。変わったファイルの一覧だけを出す（コードを見ながら、順に開けるように）。
// 題・まとめ・説明・コメント・コミットなどは、真ん中の「変更」タブ（ChangesPage.tsx）に出す。
import { useMemo } from "preact/hooks";
import { CHANGE_KIND_ORDER, fileKind, type FileKind } from "../../../shared/file-kind.ts";
import type { ChangedFile } from "../../../shared/types.ts";
import { useWorkspace } from "../workspace/context.ts";
import { STATUS_TAG } from "./ChangesPage.tsx";
import { ReviewPlaces } from "./ReviewThreadView.tsx";

/** 変わったファイルの一覧。コードを先に、設定・テスト・文書・自動で作られるファイルは種類ごとに畳んで後ろに（並びは「変更」タブと同じ） */
function FileList({ files, current }: { files: ChangedFile[]; current: string | null }) {
  const ws = useWorkspace();
  const comments = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of ws.review?.threads ?? []) if (t.path && !t.resolved) m.set(t.path, (m.get(t.path) ?? 0) + 1);
    return m;
  }, [ws.review]);
  const groups = useMemo(() => {
    const m = new Map<FileKind, ChangedFile[]>();
    for (const f of files) {
      const k = fileKind(f.path);
      const kind = k === "other" ? "code" : k;
      m.set(kind, [...(m.get(kind) ?? []), f]);
    }
    const code = m.get("code");
    return [...(code ? [{ kind: "code" as FileKind, label: "コード", open: true, files: code }] : []), ...CHANGE_KIND_ORDER.filter((k) => m.has(k.kind)).map((k) => ({ ...k, files: m.get(k.kind)! }))];
  }, [files]);
  if (!files.length) return <p class="empty">変わったファイルはありません</p>;
  const added = files.reduce((a, f) => a + f.added, 0);
  const removed = files.reduce((a, f) => a + f.removed, 0);
  return (
    <>
      <p class="sub chg-total">
        ファイル {files.length} · <span class="plus">+{added}</span> <span class="minus">−{removed}</span> · コミット {ws.changes?.commits.length ?? 0}
      </p>
      {groups.map((g) =>
        g.kind === "code" ? (
          <FileRows key={g.kind} files={g.files} current={current} comments={comments} />
        ) : (
          <details key={g.kind} class="chg-kind" open={g.open || g.files.some((f) => f.path === current)}>
            <summary>
              {g.label} <small class="sub">{g.files.length}</small>
            </summary>
            <FileRows files={g.files} current={current} comments={comments} />
          </details>
        ),
      )}
    </>
  );
}

function FileRows({ files, current, comments }: { files: ChangedFile[]; current: string | null; comments: Map<string, number> }) {
  const ws = useWorkspace();
  return (
    <ul class="chg-list">
      {files.map((f) => {
        const slash = f.path.lastIndexOf("/");
        const n = comments.get(f.path);
        return (
          <li key={f.path} data-chg-path={f.path}>
            <button class={`chg-file ${current === f.path ? "current" : ""}`} onClick={() => ws.openFile(f.path)} title={f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}>
              <span class={`dft ${f.status}`} title={STATUS_TAG[f.status].title}>
                {STATUS_TAG[f.status].short}
              </span>
              <span class="chg-name">
                {f.path.slice(slash + 1)}
                <small> {f.path.slice(0, slash + 1)}</small>
                {f.oldPath && <small class="chg-old"> ← {f.oldPath}</small>}
              </span>
              {n ? <span class="count" title="未解決のコメント">{n}</span> : null}
              {f.binary ? (
                <small class="sub">画像など</small>
              ) : (
                <small class="chg-num">
                  <span class="plus">+{f.added}</span> <span class="minus">−{f.removed}</span>
                </small>
              )}
            </button>
            <ReviewPlaces path={f.path} />
          </li>
        );
      })}
    </ul>
  );
}

export function ChangesPanel({ current }: { current: string | null }) {
  const ws = useWorkspace();
  const c = ws.changes;
  if (!c) return <p class="empty">比べる元が無いので、差分はありません（既定のブランチに居るときなど）</p>;
  return (
    <div class="chg">
      <div class="chg-base sub" title={c.baseSha}>
        比べる元: {c.baseLabel}（<code>{c.baseSha.slice(0, 7)}</code>）{" "}
        <button class="link" onClick={() => ws.openMap("changes")} title="題・まとめ・説明・コメント・コミットなどを、真ん中のタブで見る">
          変更の画面を開く ▸
        </button>
      </div>
      <div class="chg-body">
        <FileList files={c.files} current={current} />
      </div>
    </div>
  );
}
