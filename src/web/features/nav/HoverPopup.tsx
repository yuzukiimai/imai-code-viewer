// コードの上の説明を、マウスの近くに浮かべる。
// - カッコなら、役目と組のカッコの場所
// - 記号・キーワードなら、文法の解説（「早見表で見る」で早見表のその項目へ）
// - 名前なら、言語サーバーの説明（型・コメント）と、定義・実装・参照・呼び出し階層へのボタン
// - コンストラクターで受け取る部品なら、その出どころ（DI。DiView.tsx）
// - 用語集の用語なら、その説明（一番上に出す）
// - TS・JS なら、型の書き方を日本語に言い換えたもの（TypeJaView.tsx）
// - 「この行の文法を Claude に解説」で、その行に質問を送る。名前の上なら「「名前」を Claude にくわしく聞く」も出す
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { api } from "../../api/client.ts";
import { focusCard } from "../../lib/focus-card.ts";
import { askNameQ, EXPLAIN_Q } from "./ask-texts.ts";
import { markdownToHtml } from "../../lib/markdown/render.ts";
import { SYNTAX } from "../../lib/syntax/dictionary.ts";
import { isJsLike } from "../../../shared/syntax/declarations.ts";
import { DiView } from "./DiView.tsx";
import { TypeJaView } from "./TypeJaView.tsx";
import { KeyInfoHover, OtherSyntaxHover, SyntaxEntryHover } from "../syntax/SyntaxEntryView.tsx";
import { useAskPrefs } from "../threads/preferences.ts";
import { useWorkspace } from "../workspace/context.ts";
import type { HoverState } from "./useCodeHover.ts";

type Props = {
  path: string;
  hover: HoverState;
  /** 文字の位置 → 行（カッコの組の行を出すため） */
  lineOf: (offset: number) => number;
  onEnter: () => void;
  onLeave: () => void;
  onDone: () => void;
};

export function HoverPopup({ path, hover, lineOf, onEnter, onLeave, onDone }: Props) {
  const ws = useWorkspace();
  const [prefs] = useAskPrefs();
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: hover.x, top: hover.y + 16 });

  // 画面の外にはみ出さないよう、下が足りなければ上に出す（Preact 11 は数に px を付けないので、style には px を付けて渡す）
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const left = Math.max(8, Math.min(hover.x - 20, innerWidth - r.width - 8));
    const top = hover.y + 16 + r.height > innerHeight - 8 ? Math.max(8, hover.y - 12 - r.height) : hover.y + 16;
    setPlace({ left, top });
  }, [hover]);

  const { pos, syntax, text, term, ja, di, other } = hover;
  const oSyn = other?.syntax ?? null;
  const entry = syntax?.key ? SYNTAX[syntax.key] : undefined;
  const pair = syntax?.pair;
  const html = text ? markdownToHtml(text, { dir: "", isFile: (p) => ws.fileSet.has(p), isDir: (p) => ws.dirSet.has(p), imageUrl: (p) => api.rawUrl(ws.id, p) }) : "";
  const go = (kind: "definition" | "implementation" | "references") => {
    ws.nav.go(kind, path, pos.line, pos.col);
    onDone();
  };
  const askLine = () => {
    api
      .ask(ws.id, {
        question: EXPLAIN_Q,
        path,
        startLine: pos.line,
        endLine: pos.line,
        model: prefs.model,
        length: prefs.length,
      })
      .then((t) => focusCard(t.id))
      .catch((e) => ws.nav.say(e.message));
    onDone();
  };

  const askName = () => {
    api
      .ask(ws.id, {
        question: askNameQ(pos.word),
        path,
        startLine: pos.line,
        endLine: pos.line,
        model: prefs.model,
        length: prefs.length,
      })
      .then((t) => focusCard(t.id))
      .catch((e) => ws.nav.say(e.message));
    onDone();
  };

  let pairInfo = null;
  if (pair) {
    const openLine = lineOf(pair.open);
    const closeLine = lineOf(pair.close);
    const other = openLine === pos.line && closeLine !== pos.line ? closeLine : openLine;
    pairInfo = (
      <div class="hover-pair">
        {pair.role && <p>{pair.role}</p>}
        <small class="sub">
          {openLine === closeLine ? (
            "組のカッコは同じ行にあります"
          ) : (
            <>
              組のカッコ:{" "}
              <a href="#" onClick={(e) => (e.preventDefault(), ws.openFile(path, { start: other, end: other }), onDone())}>
                {other} 行目
              </a>
              （{openLine}〜{closeLine} 行目）
            </>
          )}
        </small>
      </div>
    );
  }

  return (
    <div class="hover-pop" ref={ref} style={{ left: `${place.left}px`, top: `${place.top}px` }} onMouseEnter={onEnter} onMouseLeave={onLeave}>
      {/* 並び: 型と説明 → キー → カッコ → 文法 → この行の日本語訳 → 用語 */}
      <div class="hover-body">
        {di && <DiView di={di} onDone={onDone} />}
        {html && <div class="md hover-lsp" dangerouslySetInnerHTML={{ __html: html }} />}
        {text && isJsLike(path) && <TypeJaView text={text} />}
        {other?.key && <KeyInfoHover k={other.key} alone={!oSyn && !ja} />}
        {pairInfo}
        {entry && <SyntaxEntryHover e={entry} />}
        {!entry && oSyn && <OtherSyntaxHover e={oSyn} file={path} />}
        {ja && (
          <div class="hover-ja hover-line-ja">
            <span class="badge">この行の日本語訳</span>
            <p>{ja}</p>
          </div>
        )}
        {term && (
          <div class="hover-term">
            <div>
              <span class="badge">用語</span> <strong>{term.term}</strong>
              {term.aliases.length > 0 && <small class="sub"> {term.aliases.join("・")}</small>}
            </div>
            <p>{term.desc}</p>
          </div>
        )}
      </div>
      <div class="hover-hint sub">
        {pos.word ? "⌘（Ctrl）+ クリックで定義へ・⇧ も押すと参照・" : ""}キーを押すか外を押すと閉じる
      </div>
      <div class="hover-bar">
        {pos.word && (
          <>
            <button class="link" onClick={() => go("definition")} title="⌘（Ctrl）+ クリック">
              定義へ
            </button>
            <button class="link" onClick={() => go("implementation")} title="interface などから、中身のある実装へ">
              実装へ
            </button>
            <button class="link" onClick={() => go("references")} title="⌘（Ctrl）+ Shift + クリック">
              参照を探す
            </button>
            <button class="link" onClick={() => (ws.nav.calls("in", path, pos.line, pos.col), onDone())} title="この関数を呼んでいる所と、この関数が呼んでいる所（呼び出し階層）">
              呼び出し元
            </button>
          </>
        )}
        {entry && (
          <button class="link" onClick={() => (ws.openCheatSheet(syntax!.key!), onDone())}>
            早見表で見る
          </button>
        )}
        {!entry && oSyn?.id && (
          <button class="link" onClick={() => (ws.openCheatSheet(oSyn.id!), onDone())}>
            早見表で見る
          </button>
        )}
        <span class="spacer" />
        {pos.word && (
          <button class="link" onClick={askName} title="この名前について、行に質問を送る">
            「{pos.word}」を Claude にくわしく聞く
          </button>
        )}
        <button class="link" onClick={askLine} title="この行に、文法の説明を頼む質問を送る">
          この行の文法を Claude に解説
        </button>
      </div>
    </div>
  );
}
