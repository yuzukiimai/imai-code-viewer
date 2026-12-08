// コードの右クリックのメニュー。
// 名前の上なら、定義・実装・参照・呼び出し階層へ。どの行でも、文法の解説・質問・メモ・変更履歴（git blame）。
// 変更履歴は、その場で（メニューの所に）出す。「この変更について Claude に質問」で、行の質問欄に文を入れて開く。
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { BlameInfo } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { focusCard } from "../../lib/focus-card.ts";
import { EXPLAIN_Q } from "../nav/ask-texts.ts";
import { MOD } from "../../lib/platform.ts";
import type { ComposerMode } from "../annotations/LineComposer.tsx";
import { useAskPrefs } from "../threads/preferences.ts";
import { useWorkspace } from "../workspace/context.ts";

export type LineMenuAt = {
  x: number;
  y: number;
  line: number;
  col: number;
  /** 右クリックした所の名前（無ければ null） */
  word: string | null;
  /** 選んでいる範囲（2 行以上を選んでいて、その中で右クリックしたとき） */
  rows: { start: number; end: number } | null;
};

type Props = {
  path: string;
  at: LineMenuAt;
  /** 行の入力欄を開く。text があれば、はじめから入れておく */
  compose: (range: { start: number; end: number }, mode: ComposerMode, text?: string) => void;
  onClose: () => void;
};

export function LineMenu({ path, at, compose, onClose }: Props) {
  const ws = useWorkspace();
  const [prefs] = useAskPrefs();
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: at.x, top: at.y });
  const [blame, setBlame] = useState<BlameInfo | "loading" | null>(null);
  const isGit = !!ws.project?.isGit;

  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPlace({ left: Math.max(8, Math.min(at.x, innerWidth - r.width - 8)), top: Math.max(8, Math.min(at.y, innerHeight - r.height - 8)) });
  }, [at, blame]);

  // 外を押す・Esc・スクロールで閉じる
  useEffect(() => {
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("pointerdown", down, true);
    addEventListener("keydown", key);
    addEventListener("blur", onClose);
    // コードをスクロールしたら閉じる（メニューの中のスクロールは除く）
    const scroll = (e: Event) => !ref.current?.contains(e.target as Node) && onClose();
    addEventListener("scroll", scroll, true);
    return () => {
      removeEventListener("pointerdown", down, true);
      removeEventListener("keydown", key);
      removeEventListener("blur", onClose);
      removeEventListener("scroll", scroll, true);
    };
  }, []);

  const line = { start: at.line, end: at.line };
  const word = at.word;
  const run = (fn: () => void) => () => {
    onClose();
    fn();
  };
  const explain = () => {
    const r = at.rows ?? line;
    api
      .ask(ws.id, {
        question: EXPLAIN_Q,
        path,
        startLine: r.start,
        endLine: r.end,
        model: prefs.model,
        length: prefs.length,
      })
      .then((t) => focusCard(t.id))
      .catch((e) => ws.nav.say(e.message));
  };
  const showBlame = () => {
    setBlame("loading");
    api
      .blame(ws.id, path, at.line)
      .then(setBlame)
      .catch((e) => setBlame({ error: e.message }));
  };

  return (
    <div class="line-menu" ref={ref} style={{ left: `${place.left}px`, top: `${place.top}px` }} onContextMenu={(e) => e.preventDefault()}>
      {blame ? (
        <BlameView line={at.line} blame={blame} onAsk={(b) => (onClose(), compose(line, "ask", blameQuestion(b)))} />
      ) : (
        <>
          <div class="line-menu-title">{word ? <code>{word}</code> : `${at.line}行目`}</div>
          <button disabled={!word} onClick={run(() => ws.nav.go("definition", path, at.line, at.col))}>
            定義へ移動<kbd>{MOD}+クリック</kbd>
          </button>
          <button disabled={!word} onClick={run(() => ws.nav.go("definition", path, at.line, at.col, true))} title="定義へ移動は、interface のメソッドなら実際に動く実装へ飛ぶ。こちらは interface（メソッドの名前と型だけの約束）で止まる">
            interface の定義へ移動（実装へ飛ばない）
          </button>
          <button disabled={!word} onClick={run(() => ws.nav.go("implementation", path, at.line, at.col))} title="interface などから、中身のある実装へ">
            実装へ移動
          </button>
          <button disabled={!word} onClick={run(() => ws.nav.go("references", path, at.line, at.col))}>
            参照を検索（使っている場所）<kbd>⇧{MOD}+クリック</kbd>
          </button>
          <button disabled={!word} onClick={run(() => ws.nav.calls("in", path, at.line, at.col))}>
            呼び出し階層（誰が呼んでいる？）
          </button>
          <hr />
          <button onClick={run(explain)}>{at.rows ? `${at.rows.start}〜${at.rows.end}行目の文法を Claude に解説` : "この行の文法を Claude に解説"}</button>
          <button disabled={!word} onClick={run(() => compose(line, "ask", `\`${word}\` は何ですか？どこで定義されていて、ここではどう使われていますか？`))}>
            この名前を Claude に質問
          </button>
          <button onClick={run(() => compose(at.rows ?? line, "ask"))}>この行に質問</button>
          <hr />
          <button onClick={run(() => compose(at.rows ?? line, "note"))}>この行にメモを書く</button>
          <button disabled={!isGit} onClick={showBlame} title={isGit ? "" : "Git のフォルダではないので、変更履歴はありません"}>
            この行の変更履歴（なぜこう書いた？）
          </button>
        </>
      )}
    </div>
  );
}

const blameQuestion = (b: BlameInfo) =>
  `この行は「${b.subject}」というコミット（${b.hash}・${b.date}）で最後に変わりました。なぜこう書いたのか、この変更で何をしたかったのかを、コードとコミットの内容から教えてください。`;

function BlameView({ line, blame, onAsk }: { line: number; blame: BlameInfo | "loading"; onAsk: (b: BlameInfo) => void }) {
  if (blame === "loading") {
    return (
      <p class="sub blame">
        <span class="spinner" /> 変更履歴を読んでいます…
      </p>
    );
  }
  return (
    <div class="blame">
      <div class="line-menu-title">
        <span class="badge">変更履歴</span> {line}行目{blame.hash ? "を最後に変えたコミット" : ""}
      </div>
      {blame.error ? (
        <p class="error">{blame.error}</p>
      ) : blame.uncommitted ? (
        <p>この行は、まだコミットされていない変更です。</p>
      ) : (
        <>
          <p>
            <strong>{blame.subject}</strong>
          </p>
          {blame.body && <pre class="blame-body">{blame.body}</pre>}
          <small class="sub">
            {blame.author} ・ {blame.date} ・ {blame.hash} ・ このファイルの変更は全部で {blame.fileCommits} 回
          </small>
          <div class="hover-bar">
            <button class="link" onClick={() => onAsk(blame)}>
              この変更について Claude に質問
            </button>
          </div>
        </>
      )}
    </div>
  );
}
