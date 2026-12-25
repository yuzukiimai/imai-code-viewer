// 画面の一部（用語・ツアーの手順・早見表の項目・変更のまとめ・レビューの指摘など）に質問する小さなボタン。
// 押すと質問の欄を開く。送ると、その部分の文（text）も Claude に渡す。答えは「全体への質問」（変更の画面なら変更の画面）に出る。
import { useEffect, useRef, useState } from "preact/hooks";
import type { ThreadPage } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { focusCard } from "../../lib/focus-card.ts";
import { useWorkspace } from "../workspace/context.ts";
import { QuestionForm } from "./QuestionForm.tsx";
import { ASK_ABOUT_EVENT } from "./SelectionAsk.tsx";

type Props = {
  page: ThreadPage;
  /** どの部分か（例: 用語「棚卸し」） */
  label: string;
  /** その部分の、画面に出ている文 */
  text?: string;
  /** 変更の画面で、どの変わったファイルについてか */
  file?: string;
  /** PR/MR の指摘についてなら、その指摘の id。答えはその指摘の下に出る */
  review?: string;
  /** ボタンの文字 */
  button?: string;
  /** はじめから入れておく質問 */
  initial?: string;
};

export function AskAbout({ page, label, text, file, review, button = "質問", initial }: Props) {
  const ws = useWorkspace();
  const [open, setOpen] = useState(false);
  // 「選んだところに質問」から、選んだ文を入れて開く
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const btnRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = btnRef.current;
    if (!el) return;
    const take = (e: Event) => (setDraft((initial ?? "") + (e as CustomEvent<string>).detail), setOpen(true));
    el.addEventListener(ASK_ABOUT_EVENT, take);
    return () => el.removeEventListener(ASK_ABOUT_EVENT, take);
  }, [open, initial]);
  if (!open) {
    return (
      <button class="link ask-about" ref={btnRef} onClick={() => setOpen(true)} title={`${label}について Claude に質問する`}>
        {button}
      </button>
    );
  }
  return (
    <div class="ask-about-form">
      <small class="sub">{label}について質問</small>
      <QuestionForm
        models={ws.models}
        autoFocus
        initialText={draft ?? initial}
        onCancel={() => (setOpen(false), setDraft(undefined))}
        onSubmit={async (q, p) => {
          const t = await api.ask(ws.id, { question: q, page, secLabel: label, secText: text, file, review, model: p.model, length: p.length });
          setOpen(false);
          setDraft(undefined);
          ws.nav.say(review ? "質問を送りました。答えはこの指摘の下に出ます" : page === "home" ? "質問を送りました。答えはこの画面の下に出ます" : "質問を送りました。答えは「変更」タブの下に出ます");
          focusCard(t.id);
        }}
      />
    </div>
  );
}
