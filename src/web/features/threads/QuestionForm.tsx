// 質問・返信の入力欄。モデルと回答の長さも選べる。⌘/Ctrl + Enter で送る。
import { useEffect, useRef, useState } from "preact/hooks";
import type { AnswerLength, ModelOption } from "../../../shared/types.ts";
import { getDraft, setDraft } from "../../lib/drafts.ts";
import { useAskPrefs, type AskPrefs } from "./preferences.ts";

const LENGTH_LABELS: Record<AnswerLength, string> = { short: "短く", normal: "ふつう", detail: "詳しく" };

type Props = {
  models: ModelOption[];
  placeholder?: string;
  submitLabel?: string;
  autoFocus?: boolean;
  /** はじめから入れておく文（右クリックのメニューから開いたときなど） */
  initialText?: string;
  onSubmit: (question: string, prefs: AskPrefs) => Promise<void>;
  onCancel?: () => void;
  /** 書きかけを覚える名前（範囲を選び直しても文を残す） */
  draftKey?: string;
};

export function QuestionForm({ models, placeholder = "わからないことを書いてください", submitLabel = "質問する", autoFocus, initialText = "", onSubmit, onCancel, draftKey }: Props) {
  const [text, setText] = useState(initialText || getDraft(draftKey));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [prefs, setPrefs] = useAskPrefs();
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (autoFocus && el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, [autoFocus]);

  const submit = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await onSubmit(text.trim(), prefs);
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
        placeholder={placeholder}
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
        <small class="sub">⌘/Ctrl + Enter で送信</small>
        <label class="qform-lbl" title="回答に使うモデル">
          モデル{" "}
        <select value={prefs.model} onChange={(e) => setPrefs({ ...prefs, model: e.currentTarget.value })} title="回答に使うモデル">
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
        </label>
        <label class="qform-lbl">
          長さ{" "}
        <select value={prefs.length} onChange={(e) => setPrefs({ ...prefs, length: e.currentTarget.value as AnswerLength })} title="回答の長さ。短く: 結論と要る理由だけ／ふつう: 結論と要る分の説明／詳しく: 流れや関係するファイルまで">
          {(Object.keys(LENGTH_LABELS) as AnswerLength[]).map((k) => (
            <option key={k} value={k}>
              {LENGTH_LABELS[k]}
            </option>
          ))}
        </select>
        </label>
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
