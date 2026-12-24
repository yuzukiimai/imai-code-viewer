// HTML のプレビュー。フォルダの中のファイルを、パスの形の URL（server/routes/site.ts）で枠の中に出す。
// - 枠には sandbox を付ける（サーバーも付ける）。スクリプトは動くが、このアプリには触れない
// - 読み直すのは、その HTML か、それが読んでいるファイルが変わったときだけ（ほかのファイルが変わるたびに読み直すと、先頭に戻ってしまう）。
//   読み直しても、タブを行き来しても、読んでいた所に戻す（枠の中のスクリプトと知らせ合う）
// - 枠の中で文字を選ぶと「選んだところに質問」を出す。枠の中は読めないので、サーバーが足したスクリプト（site-pick.ts）から知らせてもらう。
//   選んだ文を元の HTML から探し、その行への質問にする。見つからなければ（スクリプトが描いた文など）、ファイル全体への質問にする
// - 行への質問・メモと、その入力欄は、枠の中には置けないので、右の欄に出す
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api } from "../../api/client.ts";
import { handOffAsk } from "../../lib/handoff.ts";
import { blankReason } from "../../lib/html-blank.ts";
import { htmlRefs } from "../../lib/html-refs.ts";
import { findLines } from "../../lib/html-lines.ts";
import type { LineItems } from "../annotations/group.ts";
import { LineItemsView } from "../annotations/LineItemsView.tsx";
import { useWorkspace } from "../workspace/context.ts";
import { useAnnotationsShown } from "./preferences.ts";

/** 読んでいた所。[スクロールする入れ物, 横, 縦] の並び。中身は枠の中のスクリプトが作り、同じ HTML の枠にだけ返す */
type Spots = [string, number, number][];
const spots = new Map<string, Spots>();
function readSpots(v: unknown): Spots | null {
  if (!Array.isArray(v) || v.length > 20) return null;
  return v.every((x) => Array.isArray(x) && x.length === 3 && typeof x[0] === "string" && x[0].length < 300 && Number.isFinite(x[1]) && Number.isFinite(x[2])) ? (v as Spots) : null;
}

type Pick = { text: string; before: string; x: number; y: number; at: string };

/** 枠から来たものは信用しない。形を確かめて、使うものだけ取り出す */
function readPick(v: unknown): Pick | null {
  if (!v || typeof v !== "object") return null;
  const p = v as Record<string, unknown>;
  if (typeof p.text !== "string" || !p.text.trim() || typeof p.before !== "string" || typeof p.at !== "string") return null;
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  return { text: p.text.slice(0, 20_000), before: p.before.slice(-2000), at: p.at, x: p.x as number, y: p.y as number };
}

function readKey(v: unknown): KeyboardEventInit | null {
  if (!v || typeof v !== "object") return null;
  const k = v as Record<string, unknown>;
  if (typeof k.key !== "string" || typeof k.code !== "string" || !["KeyJ", "KeyP", "KeyB", "KeyK", "KeyF", "KeyH", "KeyL", "Backquote"].includes(k.code)) return null;
  const init = { key: k.key, code: k.code, metaKey: k.metaKey === true, ctrlKey: k.ctrlKey === true, shiftKey: k.shiftKey === true, altKey: k.altKey === true };
  return init.metaKey || init.ctrlKey || init.altKey ? init : null;
}

/** 枠の URL のパスから、フォルダの中のパス（枠の中のリンクで、別の HTML へ移っていることがある） */
function pathAt(at: string): string | null {
  const m = /^\/api\/projects\/[^/]+\/(?:site|site-ignored\/[^/]+)\/(.*)$/.exec(at);
  if (!m) return null;
  try {
    const p = decodeURIComponent(m[1]!);
    return p === "" || p.endsWith("/") ? `${p}index.html` : p;
  } catch {
    return null;
  }
}

type Props = {
  path: string;
  site: { url: string; error: string };
  text: string;
  /** 行への質問・メモ（範囲の最後の行 → 中身） */
  items: Map<number, LineItems>;
  /** 行への質問の入力欄。開いていなければ null */
  composer: ComponentChildren;
  /** 質問の欄を、文を入れて開く。null ならファイル全体 */
  onAsk: (range: { start: number; end: number } | null, text: string) => void;
};

export function HtmlPreview({ path, site, text, items, composer, onAsk }: Props) {
  const ws = useWorkspace();
  const frame = useRef<HTMLIFrameElement>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [shown] = useAnnotationsShown();
  const blank = useMemo(() => blankReason(text), [text]);
  const places = useMemo(() => [...items].sort((a, b) => a[0] - b[0]), [items]);

  // 読み直した回数。変わると枠を読み直す
  const [version, setVersion] = useState(0);
  const shownText = useRef(text);
  const refs = useMemo(() => htmlRefs(text, path), [text, path]);
  useEffect(() => {
    if (shownText.current === text) return;
    shownText.current = text;
    setVersion((v) => v + 1);
  }, [text]);
  const seenChange = useRef(ws.lastChanged);
  useEffect(() => {
    if (seenChange.current === ws.lastChanged) return;
    seenChange.current = ws.lastChanged;
    const p = ws.lastChanged.paths;
    // どれが変わったか分からないとき（null）は、HTML の文字が変わったかだけで決める（上の effect）
    if (p?.some((x) => refs.has(x))) setVersion((v) => v + 1);
  }, [ws.lastChanged, refs]);
  const spotKey = `${ws.id}:${path}`;

  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow || !e.data || typeof e.data !== "object") return;
      if ("icvScroll" in e.data) {
        const at = typeof e.data.at === "string" ? pathAt(e.data.at) : null;
        const s = readSpots(e.data.icvScroll);
        if (s && at === path) spots.set(spotKey, s);
        return;
      }
      // 枠の用意ができた。前に読んでいた所を返す
      if ("icvReady" in e.data) {
        const s = typeof e.data.icvReady === "string" && pathAt(e.data.icvReady) === path ? spots.get(spotKey) : null;
        if (s) frame.current.contentWindow?.postMessage({ icvScrollTo: s }, "*");
        return;
      }
      // 枠の中で押した、アプリのショートカット。枠を使っている間だけ、画面を切り替えるだけの決まったキーに限って受ける
      if ("icvKey" in e.data) {
        const k = readKey(e.data.icvKey);
        if (k && document.activeElement === frame.current) frame.current.dispatchEvent(new KeyboardEvent("keydown", { ...k, bubbles: true, cancelable: true }));
        return;
      }
      if (!("icvPick" in e.data)) return;
      setPick(readPick(e.data.icvPick));
    };
    const hide = (e: Event) => !(e.target as Element | null)?.closest?.(".sel-ask") && setPick(null);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setPick(null);
    addEventListener("message", on);
    addEventListener("mousedown", hide);
    addEventListener("scroll", hide, true);
    addEventListener("keydown", key);
    return () => {
      removeEventListener("message", on);
      removeEventListener("mousedown", hide);
      removeEventListener("scroll", hide, true);
      removeEventListener("keydown", key);
    };
  }, [path, spotKey]);
  useEffect(() => setPick(null), [path, site.url]);
  // 枠の中を押したことは、アプリには届かない。入力の行き先が枠へ移ったら、枠を押したことにする（開いているメニューを閉じ、このペインを選ぶ）
  useEffect(() => {
    const onBlur = () =>
      setTimeout(() => {
        const el = frame.current;
        if (!el || document.activeElement !== el) return;
        for (const E of [PointerEvent, MouseEvent]) el.dispatchEvent(new E(E === PointerEvent ? "pointerdown" : "mousedown", { bubbles: true }));
      }, 0);
    addEventListener("blur", onBlur);
    return () => removeEventListener("blur", onBlur);
  }, []);

  const ask = async (p: Pick) => {
    setPick(null);
    const one = p.text.replace(/\s+/g, " ").trim();
    const q = `「${one.length > 300 ? `${one.slice(0, 300)}…` : one}」\n`;
    const to = pathAt(p.at) ?? path;
    if (to === path) return onAsk(findLines(text, p.text, p.before), q);
    // 枠の中のリンクで移った先: そのファイルを開いて質問する
    try {
      const r = findLines((await api.file(ws.id, to)).text, p.text, p.before);
      handOffAsk({ path: to, start: r?.start ?? 0, end: r?.end ?? 0, text: q });
      ws.openFile(to, r);
    } catch (e) {
      ws.nav.say(`${to} を開けませんでした: ${(e as Error).message}`);
    }
  };

  if (!site.url) return <p class={`empty ${site.error ? "error" : ""}`}>{site.error || "読み込んでいます…"}</p>;
  const box = pick && frame.current?.getBoundingClientRect();
  return (
    <>
      {blank && (
        <div class="html-blank" role="note">
          <b>この HTML は、プレビューでは真っ白になりそうです。</b>
          <p>
            中身が空で、スクリプト（<code>{blank.src}</code>）が後から画面を描く作りですが、そのスクリプトを読めません。{blank.why}。
          </p>
          <p>画面を見るには、この HTML のプロジェクトを動かして（<code>pnpm dev</code> など）、ブラウザで開いてください。</p>
        </div>
      )}
      <div class="html-body">
        <iframe
          ref={frame}
          class="html-preview"
          title={`${path} のプレビュー`}
          src={`${site.url}?v=${version}`}
          sandbox="allow-scripts"
          referrerpolicy="no-referrer"
        />
        {(composer || (shown && places.length > 0)) && (
          <aside class="html-side">
            {composer}
            {shown &&
              places.map(([line, it]) => <LineItemsView key={line} items={it} />)}
          </aside>
        )}
      </div>
      {pick && box && (
        <button
          class="sel-ask primary"
          style={{
            left: `${Math.min(Math.max(box.left, box.left + pick.x + 8), innerWidth - 160)}px`,
            top: `${Math.min(Math.max(box.top, box.top + pick.y + 12), innerHeight - 40)}px`,
          }}
          onClick={() => void ask(pick)}
        >
          選んだところに質問
        </button>
      )}
    </>
  );
}
