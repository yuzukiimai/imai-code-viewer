// ファイルの見出しの「学ぶ ▾」。決まった質問（ファイルの概要・理解度チェック）を送る・ファイル全体に質問・日本語訳を作り直す。
import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../../api/client.ts";
import { focusCard } from "../../lib/focus-card.ts";
import { useJobModel } from "../learn/ModelSelect.tsx";
import { useAskPrefs } from "../threads/preferences.ts";
import { useWorkspace } from "../workspace/context.ts";
import { useJaGrain } from "./preferences.ts";

/** 決まった質問 */
export const LEARN_Q = {
  summary:
    "このファイルの概要を教えてください。(1) このファイルの役割を1〜2文で、(2) 主な関数・クラスと、それぞれが何をするか、(3) どこから使われていて、何を使っているか（`パス:行` で）、(4) 初めて読むときのコツ（どこから読むとよいか）。",
  quiz: "このファイルを理解できたか確かめたいので、初心者向けのクイズを3問出してください。1問ずつ出して、私が答えたら正解かどうかと解説を伝えてから、次の問題を出してください。答えは先に言わないでください。",
};

type Props = {
  path: string;
  /** 日本語訳を作れるファイルか（コードで見ているとき） */
  canJa: boolean;
  onWholeFile: () => void;
  /** 日本語訳を出す（作り直したとき、訳の欄を開く） */
  showJa: () => void;
  /** 今、日本語訳を出しているか。出していなければ「表示する」（出すだけ）、出していれば「作り直す」 */
  jaShown: boolean;
};

export function LearnMenu({ path, canJa, onWholeFile, showJa, jaShown }: Props) {
  const ws = useWorkspace();
  const [prefs] = useAskPrefs();
  const [model] = useJobModel();
  const [grain] = useJaGrain();
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !boxRef.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("mousedown", onDown);
    addEventListener("keydown", onKey);
    return () => {
      removeEventListener("mousedown", onDown);
      removeEventListener("keydown", onKey);
    };
  }, [open]);

  const ask = (kind: keyof typeof LEARN_Q) => {
    setOpen(false);
    api
      .ask(ws.id, { question: LEARN_Q[kind], path, model: prefs.model, length: prefs.length })
      // 送った質問の札へ移る
      .then((t) => focusCard(t.id))
      .catch((e) => ws.nav.say(`送れませんでした: ${e.message}`));
  };
  const remakeJa = () => {
    setOpen(false);
    showJa();
    api.startJa(ws.id, path, grain, model).catch((e) => ws.nav.say(e.message));
  };

  return (
    <div class="related-menu" ref={boxRef}>
      <button class="link" aria-expanded={open} onClick={() => setOpen(!open)} title="このファイルを学ぶ（概要・理解度チェック・ファイル全体への質問）">
        学ぶ ▾
      </button>
      {open && (
        <div class="related-pop learn-pop">
          <button class="related-item" onClick={() => ask("summary")}>
            <span>このファイルの概要を Claude に聞く</span>
            <small class="sub">役割・主な関数・つながり・読むコツ</small>
          </button>
          <button class="related-item" onClick={() => ask("quiz")}>
            <span>理解度チェック（クイズを出してもらう）</span>
            <small class="sub">1 問ずつ出して、答えると解説</small>
          </button>
          <button class="related-item" onClick={() => (setOpen(false), onWholeFile())}>
            <span>ファイル全体に質問を書く</span>
          </button>
          {canJa && (
            <button class="related-item" onClick={jaShown ? remakeJa : () => (setOpen(false), showJa())}>
              <span>{jaShown ? "日本語訳を作り直す" : "日本語訳を表示する"}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
