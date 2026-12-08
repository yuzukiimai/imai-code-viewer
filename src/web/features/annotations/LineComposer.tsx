// 行（範囲）の「+」で開く入力欄。「質問」と「メモ」を切り替えられる。選んだほうはブラウザが覚える。
import { useState } from "preact/hooks";
import { api } from "../../api/client.ts";
import { focusCard } from "../../lib/focus-card.ts";
import { NoteForm } from "../notes/NoteForm.tsx";
import { QuestionForm } from "../threads/QuestionForm.tsx";
import { useWorkspace } from "../workspace/context.ts";

type Range = { start: number; end: number };
export type ComposerMode = "ask" | "note";
type Mode = ComposerMode;
const KEY = "icv.composerMode";

type Props = { path: string; range: Range; onDone: () => void; initialMode?: Mode; initialText?: string; /** Markdown のプレビューの中か（例文を変える） */ md?: boolean };

export function LineComposer({ path, range, onDone, initialMode, initialText, md }: Props) {
  const ws = useWorkspace();
  const [mode, setModeState] = useState<Mode>(() => initialMode ?? (localStorage.getItem(KEY) === "note" ? "note" : "ask"));
  const setMode = (m: Mode) => {
    localStorage.setItem(KEY, m);
    setModeState(m);
  };
  const where = range.start === range.end ? `${range.start}行目` : `${range.start}〜${range.end}行目`;

  return (
    <div class="inline-block composer">
      <div class="composer-head">
        <div class="segmented inline" role="group" aria-label="質問かメモか">
          <button aria-pressed={mode === "ask"} onClick={() => setMode("ask")}>
            質問
          </button>
          <button aria-pressed={mode === "note"} onClick={() => setMode("note")}>
            メモ
          </button>
        </div>
        <span class="sub">
          {where}
          {mode === "ask" ? "に質問" : "にメモを書く"}
        </span>
      </div>
      {mode === "ask" ? (
        <QuestionForm
          models={ws.models}
          autoFocus
          initialText={initialText}
          draftKey={`ask-line:${path}`}
          placeholder={md ? "例: この段落は何を言っている？ / この言葉の意味は？" : "例: この useEffect は何をしているの？ / この ?. の意味は？"}
          onCancel={onDone}
          onSubmit={async (q, p) => {
            const t = await api.ask(ws.id, { question: q, path, startLine: range.start, endLine: range.end, model: p.model, length: p.length });
            onDone();
            focusCard(t.id);
          }}
        />
      ) : (
        <NoteForm
          autoFocus
          draftKey={`note-line:${path}`}
          onCancel={onDone}
          onSubmit={async (text) => {
            await api.addNote(ws.id, { path, startLine: range.start, endLine: range.end, text });
            onDone();
          }}
        />
      )}
    </div>
  );
}
