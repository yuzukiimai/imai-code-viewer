// コードの上にマウスを置くと、少し待ってから説明を出す。
// - 名前の上: 言語サーバーの説明（型・コメント）と、文法の解説（const・async など）。コンストラクターで受け取る部品なら、その出どころ（DI）
// - 記号の上: 文法の解説（?. や => など）と、カッコなら組と役目
// - 用語集の用語の上: その用語の説明（どの言語のファイルでも）
// - jaAt があれば（JS・TS 以外のファイルで、日本語訳があるとき）、その行の日本語訳
// - otherAt があれば（シェル・YAML・JSON などのファイル）、その書き方の解説と、キーの場所・ファイルの中の説明
// 同じ所の上で動かしても聞き直さない。言語サーバーの答えは、ファイルが変わるまで覚えておく。
import type { RefObject } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../../api/client.ts";
import { codePosAt, type CodePos } from "../../lib/caret.ts";
import type { SyntaxInfo } from "../../../shared/syntax/code-syntax.ts";
import type { DiInfo, GlossaryEntry } from "../../../shared/types.ts";
import { useWorkspace } from "../workspace/context.ts";
import type { OtherResult } from "../../lib/syntax/other-resolve.ts";

const DELAY_MS = 350;
const HIDE_MS = 250;

export type HoverState = { pos: CodePos; x: number; y: number; text: string; syntax: SyntaxInfo | null; term: GlossaryEntry | null; ja?: string | null; di?: DiInfo; other?: OtherResult | null };

/** explain: 行と桁（1 から）の文字の、文法の解説とカッコの組。termAt: 同じ所にある用語集の用語 */
export function useCodeHover(
  path: string,
  bodyRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  explain: (line: number, col: number) => SyntaxInfo | null,
  termAt: (line: number, col: number) => GlossaryEntry | null,
  jaAt?: (line: number) => string | null,
  otherAt?: (line: number, col: number) => OtherResult | null,
) {
  const ws = useWorkspace();
  const [hover, setHover] = useState<HoverState | null>(null);
  const cache = useRef(new Map<string, { text: string; di?: DiInfo }>());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const current = useRef("");
  const explainRef = useRef(explain);
  explainRef.current = explain;
  const termRef = useRef(termAt);
  termRef.current = termAt;
  const jaRef = useRef(jaAt);
  jaRef.current = jaAt;
  const otherRef = useRef(otherAt);
  otherRef.current = otherAt;

  // ファイルを変えたら閉じる。フォルダの中で何か変わったとき（ほかのファイルの保存・ターミナルの作業など）は、
  // 覚えた答えだけ捨てて、出している説明は閉じない（閉じると、見ている途中で勝手に消える）
  useEffect(() => {
    setHover(null);
    current.current = "";
  }, [path]);
  useEffect(() => {
    cache.current.clear();
  }, [path, ws.filesVersion]);

  const hideSoon = () => {
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      current.current = "";
      setHover(null);
    }, HIDE_MS);
  };
  /** 出している説明を残す。説明の上にマウスが来たら、途中で通った所の「次の説明」の待ちもやめる */
  const keep = () => clearTimeout(hideTimer.current);
  const stay = () => {
    clearTimeout(timer.current);
    keep();
  };

  useEffect(() => {
    const el = bodyRef.current;
    if (!el || !enabled) return;
    const onMove = (e: MouseEvent) => {
      // 説明はコードの欄の中に置くので、説明の上の動きもここに来る。
      // 説明へ向かう途中で通った行の待ちが残っていると、説明に着いた後に差し替え・閉じてしまうので、やめる
      if ((e.target as HTMLElement).closest(".hover-pop")) return stay();
      clearTimeout(timer.current);
      const x = e.clientX;
      const y = e.clientY;
      timer.current = setTimeout(async () => {
        const pos = codePosAt(x, y, true);
        if (!pos) return hideSoon();
        const syntax = explainRef.current(pos.line, pos.charCol);
        const term = termRef.current(pos.line, pos.charCol);
        const ja = jaRef.current?.(pos.line) ?? null;
        const o = otherRef.current?.(pos.line, pos.charCol) ?? null;
        const other = o?.syntax || o?.key ? o : null;
        // 名前は名前ごと、記号は文字ごとに 1 つの説明
        const key = pos.word ? `${pos.line}:${pos.col}` : `${pos.line}:c${pos.charCol}`;
        if (key === current.current) return keep();
        current.current = key;
        keep();
        let text = "";
        let di: DiInfo | undefined;
        if (pos.word) {
          const hit = cache.current.get(key);
          if (hit !== undefined) ({ text, di } = hit);
          else {
            try {
              ({ text, di } = await api.hover(ws.id, path, pos.line, pos.col));
              cache.current.set(key, { text, di });
            } catch {
              // 失敗は覚えない（次に置いたときに聞き直す）
            }
          }
        }
        if (current.current !== key) return;
        setHover(text || di || syntax?.key || syntax?.pair || term || ja || other ? { pos, x, y, text, syntax, term, ja, di, other } : null);
      }, DELAY_MS);
    };
    const onLeave = () => {
      clearTimeout(timer.current);
      hideSoon();
    };
    // コードが動くスクロール（コードの欄か、それを含む所）のときだけ閉じる。
    // ほかの所（ターミナルの出力・Claude の答えが流れる欄など）のスクロールでは閉じない
    const onScroll = (e: Event) => {
      const t = e.target;
      if (t instanceof Element && t.closest(".hover-pop")) return;
      if (t instanceof Node && t !== document && !t.contains(el)) return;
      current.current = "";
      setHover(null);
    };
    // キーを押す・説明の外を押すと閉じる（⌘・Shift などは、⌘+クリックのために閉じない）
    const onKey = (e: KeyboardEvent) => {
      if (["Meta", "Control", "Shift", "Alt"].includes(e.key)) return;
      clearTimeout(timer.current);
      current.current = "";
      setHover(null);
    };
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest(".hover-pop")) return;
      clearTimeout(timer.current);
      current.current = "";
      setHover(null);
    };
    el.addEventListener("mousemove", onMove);
    el.addEventListener("mouseleave", onLeave);
    addEventListener("scroll", onScroll, true);
    addEventListener("keydown", onKey);
    addEventListener("pointerdown", onDown, true);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("pointerdown", onDown, true);
      clearTimeout(timer.current);
      el.removeEventListener("mousemove", onMove);
      el.removeEventListener("mouseleave", onLeave);
      removeEventListener("scroll", onScroll, true);
    };
  }, [bodyRef.current, enabled, path, ws.id]);

  return { hover, keep: stay, hideSoon, close: () => ((current.current = ""), setHover(null)) };
}
