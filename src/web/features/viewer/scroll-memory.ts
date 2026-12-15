// タブごとの、読んでいた所（スクロールの位置）。コード・プレビュー・地図・トップなど、どのタブでも（ペインの本体で覚える。Panes.tsx）。
// - タブを移っても、ファイルを開き直しても、戻る・進むでも、前に読んでいた所から。初めてなら先頭から
// - 行を選んで開いたとき（URL の L=）は、その行へ移る方を使う
// - 中身は後からできる（コードの色付け・地図の図など）ので、高さが足りるまで少し待って戻す。待つ間に自分で動かしたらやめる
// - 位置はブラウザに覚え、読み直しても戻る（新しいものから 300 タブまで）
import { useEffect, useLayoutEffect, useRef } from "preact/hooks";

const KEY = "icv.scroll";
const MAX = 300;
/** 戻すのを待つ長さ（ミリ秒） */
const WAIT = 4000;
const saved = (() => {
  try {
    return new Map<string, number>(Object.entries(JSON.parse(localStorage.getItem(KEY) ?? "{}")));
  } catch {
    return new Map<string, number>();
  }
})();
let timer = 0;
/** 覚える（書き込みはまとめて、少し待ってから） */
function remember(key: string, top: number) {
  saved.delete(key);
  saved.set(key, Math.round(top));
  clearTimeout(timer);
  timer = setTimeout(() => {
    const list = [...saved].slice(-MAX);
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(list)));
  }, 400) as unknown as number;
}

/**
 * box: スクロールする箱。tab: タブの名前（file:<パス> など）。toLine: 行へ移るとき（覚えた所へは戻さない）。
 * プロジェクトごとに分ける（URL の /p/<id>）
 */
export function useScrollMemory(box: () => HTMLElement | null, tab: string | null, toLine: boolean) {
  /** 戻している間は覚えない（中身が入れ替わるときのスクロールを、覚え違えないように） */
  const restoring = useRef(false);
  const key = tab ? `${location.pathname.split("?")[0]}|${tab}` : null;
  useLayoutEffect(() => {
    const el = box();
    if (!el || !key) return;
    const target = toLine ? 0 : (saved.get(key) ?? 0);
    restoring.current = true;
    el.scrollTop = 0;
    if (toLine || !target) {
      // 中身を描いたあとのスクロールを覚えないよう、1 こま待つ
      const r = requestAnimationFrame(() => (restoring.current = false));
      return () => cancelAnimationFrame(r);
    }
    const until = Date.now() + WAIT;
    let raf = 0;
    const stop = () => {
      restoring.current = false;
      cancelAnimationFrame(raf);
      el.removeEventListener("wheel", stop);
      el.removeEventListener("pointerdown", stop);
      el.removeEventListener("keydown", stop);
    };
    // 自分で動かしたら、そこで戻すのをやめる
    el.addEventListener("wheel", stop, { passive: true });
    el.addEventListener("pointerdown", stop);
    el.addEventListener("keydown", stop);
    const tick = () => {
      el.scrollTop = target;
      if (Math.abs(el.scrollTop - target) < 2 || Date.now() > until) return stop();
      raf = requestAnimationFrame(tick);
    };
    tick();
    return stop;
  }, [key, toLine]);
  // 動かすたびに覚える
  useEffect(() => {
    const el = box();
    if (!el || !key) return;
    const on = () => {
      if (!restoring.current) remember(key, el.scrollTop);
    };
    el.addEventListener("scroll", on, { passive: true });
    return () => el.removeEventListener("scroll", on);
  }, [key]);
}
