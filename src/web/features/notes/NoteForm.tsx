// メモの入力欄。⌘/Ctrl + Enter で保存する。新しいメモにも、直すときにも使う。
import { useEffect, useRef, useState } from "preact/hooks";
import { getDraft, setDraft } from "../../lib/drafts.ts";

type Props = {
  initial?: string;
  submitLabel?: string;
  autoFocus?: boolean;
  onSubmit: (text: string) => Promise<void>;
  onCancel?: () => void;
  /** 書きかけを覚える名前（範囲を選び直しても文を残す） */
  draftKey?: string;
};

export function NoteForm({ initial = "", submitLabel = "メモを残す", autoFocus, onSubmit, onCancel, draftKey }: Props) {
  const [text, setText] = useState(initial || getDraft(draftKey));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);

  const submit = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await onSubmit(text.trim());
      setText("");
      setDraft(draftKey, "");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      class="qform"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <textarea
        ref={ref}
        value={text}
        rows={3}
        placeholder="自分用のメモ（Markdown が使えます）"
        onInput={(e) => (setText(e.currentTarget.value), setDraft(draftKey, e.currentTarget.value))}
        onKeyDown={(e) => {
          // 日本語の変換中の Enter では送らない。Esc では閉じない（書いた文を消さないため）
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
      />
      {error && <p class="error">{error}</p>}
      <div class="qform-bar">
        <small class="sub">⌘/Ctrl + Enter で保存</small>
        <span class="spacer" />
        {onCancel && (
          <button type="button" class="link" onClick={() => (setDraft(draftKey, ""), onCancel())}>
            キャンセル
          </button>
        )}
        <button type="submit" class="primary" disabled={busy || !text.trim()}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
