// ファイルごとの、読んでいた所（スクロールの位置）。
// ファイルを開いたら先頭から。前に開いたファイルなら、前に読んでいた所へ戻す（戻る・進むでも同じ）。
// 行を選んで開いたとき（URL の L=）は、その行へ移る方を使う。
// 位置はブラウザに覚え、読み直しても戻る（新しいものから 300 ファイルまで）
import { useEffect, useLayoutEffect } from "preact/hooks";

const KEY = "icv.scroll";
const MAX = 300;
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
/** プロジェクトごとに分ける（URL の /p/<id>） */
const keyOf = (path: string) => `${location.pathname}|${path}`;

export function useScrollMemory(path: string, el: () => HTMLElement | null, ready: boolean, toLine: boolean) {
  // 開いたらすぐ先頭へ（前のファイルの位置を残さない）
  useLayoutEffect(() => {
    const box = el();
    if (box) box.scrollTop = 0;
  }, [path]);
  // 中身ができたら、前に読んでいた所へ
  useLayoutEffect(() => {
    if (!ready || toLine) return;
    const box = el();
    const top = saved.get(keyOf(path));
    if (box && top) box.scrollTop = top;
  }, [path, ready]);
  // 動かすたびに覚える
  useEffect(() => {
    const box = el();
    if (!box || !ready) return;
    const key = keyOf(path);
    const on = () => remember(key, box.scrollTop);
    box.addEventListener("scroll", on, { passive: true });
    return () => box.removeEventListener("scroll", on);
  }, [path, ready]);
}
