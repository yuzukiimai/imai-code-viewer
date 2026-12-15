// 1 つのメモ。直す・たたむ（解決済みにしない）・解決済みにしてたたむ・消すができる。
import { AnchorNote } from "../annotations/AnchorNote.tsx";
import { useRef, useState } from "preact/hooks";
import type { Note } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { ConfirmButton } from "../../components/ConfirmButton.tsx";
import { useFolded } from "../../lib/folded.ts";
import { markdownToHtml } from "../../lib/markdown/render.ts";
import { useRichContent } from "../markdown/useRichContent.ts";
import { useWorkspace } from "../workspace/context.ts";
import { NoteForm } from "./NoteForm.tsx";

export const notePlace = (n: Note) => `${n.path}:${n.startLine}${n.endLine !== n.startLine ? `-${n.endLine}` : ""}`;

export function NoteView({ note: n }: { note: Note }) {
  const ws = useWorkspace();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  // 解決済みにしないで畳む
  const [folded, setFolded] = useFolded(n.id);
  const ref = useRef<HTMLDivElement>(null);
  const onClick = useRichContent(ref, [n.text, open, editing]);

  const lines = n.startLine === n.endLine ? `${n.startLine}` : `${n.startLine}〜${n.endLine}`;
  // 解決済み: ふだんは 1 行にたたむ。たたんでいても、未解決に戻す・削除はできる（質問と同じ）
  if (n.resolved && !editing) {
    const head = (
      <div class="thread-head">
        <button type="button" class="rstoggle" onClick={() => setOpen(!open)} title={open ? "たたむ" : "開いて中身を見る"}>
          {open ? "▾" : "▸"} <b class="ok">✓ 解決済み</b> <span>メモ（{n.createdAt.slice(0, 10)}・{lines} 行目）</span>
          {!open && <span class="sub"> · {n.text.slice(0, 80)}</span>}
        </button>
        <span class="spacer" />
        <button class="link" onClick={() => api.updateNote(ws.id, n.id, { resolved: false })}>
          未解決に戻す
        </button>
        <ConfirmButton label="削除" onConfirm={() => api.removeNote(ws.id, n.id)} />
      </div>
    );
    return (
      <div class={`note resolved ${open ? "" : "collapsed"}`} data-card={n.id} ref={ref} onClick={onClick}>
        {head}
        {open && (
          <>
            <AnchorNote x={n} kind="メモ" />
            <div class="md" dangerouslySetInnerHTML={{ __html: markdownToHtml(n.text, { dir: "", isFile: (p) => ws.fileSet.has(p), isDir: (p) => ws.dirSet.has(p) }) }} />
          </>
        )}
      </div>
    );
  }

  const resolveBtn = (
    <button class="link" onClick={() => api.updateNote(ws.id, n.id, { resolved: true })} title="解決したらたたむ">
      ✓ 解決済みにする
    </button>
  );
  if (folded && !editing) {
    return (
      <div class="note collapsed" data-card={n.id}>
        <div class="thread-head">
          <button type="button" class="rstoggle" onClick={() => setFolded(false)} title="開いて中身を見る">
            ▸ <span>📝 メモ（{lines} 行目）</span>
            <span class="sub"> · {n.text.slice(0, 80)}</span>
          </button>
          <span class="spacer" />
          {resolveBtn}
          <ConfirmButton label="削除" onConfirm={() => api.removeNote(ws.id, n.id)} />
        </div>
      </div>
    );
  }

  return (
    <div class={`note ${n.resolved ? "resolved" : ""}`} data-card={n.id} ref={ref} onClick={onClick}>
      <div class="thread-head">
        <button type="button" class="rstoggle fold" onClick={() => setFolded(true)} title="たたむ（解決済みにはしない）">
          ▾
        </button>
        <span class="note-label">📝 メモ（{n.createdAt.slice(0, 10)}・{lines} 行目）</span>
        <span class="spacer" />
        {!editing && (
          <button class="link" onClick={() => setEditing(true)}>
            直す
          </button>
        )}
        {resolveBtn}
        <ConfirmButton label="削除" onConfirm={() => api.removeNote(ws.id, n.id)} />
      </div>
      <AnchorNote x={n} kind="メモ" />
      {editing ? (
        <NoteForm
          initial={n.text}
          submitLabel="保存"
          autoFocus
          onCancel={() => setEditing(false)}
          onSubmit={async (text) => {
            await api.updateNote(ws.id, n.id, { text });
            setEditing(false);
          }}
        />
      ) : (
        <div class="md" dangerouslySetInnerHTML={{ __html: markdownToHtml(n.text, { dir: "", isFile: (p) => ws.fileSet.has(p), isDir: (p) => ws.dirSet.has(p) }) }} />
      )}
    </div>
  );
}
