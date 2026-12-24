// コードの表示で選んだもの。ブラウザに覚えさせ、次も同じものから始める。
import type { JaGrain } from "../../../shared/types.ts";
import { useEffect, useState } from "preact/hooks";
import { useStored } from "../../lib/stored.ts";

const flag = (key: string, initial: boolean) =>
  useStored(
    key,
    (raw) => (raw === null ? initial : raw === "1"),
    (v) => (v ? "1" : "0"),
  );

/** ツリーに、.gitignore で外したファイルも出すか（はじめは出さない） */
export const useShowIgnored = () => flag("icv.treeIgnored", false);

/** .md をプレビューで出すか（はじめはプレビュー） */
export const useMdPreview = () => flag("icv.mdPreview", true);

/** .html をプレビューで出すか（はじめはコード。HTML はコードとして読むことが多いため） */
export const useHtmlPreview = () => flag("icv.htmlPreview", false);

/** 上の帯の「このファイル オン／オフ」: すべてのファイルで、コードの上の「このファイル」の帯を出すか（はじめは出す）。
 * 帯の見出しの ▾ で畳むのとは別で、オフなら帯ごと出さない */
export const useFileBarShown = () => flag("icv.fileBar.show", true);

/** 上の帯の「質問・メモ オン／オフ」: すべてのファイルで、行の下に質問・メモの札を出すか（はじめは出す）。
 * 隠しても、行番号の色は残す。札へ移るとき（一覧から選ぶ・送る）はオンに戻す（lib/focus-card.ts） */
export const ANNOTATIONS_KEY = "icv.annotations.show";
export const useAnnotationsShown = () => flag(ANNOTATIONS_KEY, true);

/** 上の帯の「日本語訳 オン／オフ」: すべてのファイルで、コードの右に日本語訳を出すか（はじめは出さない） */
export const useJaAll = () => flag("icv.jaView", false);

// ファイルの上の「日本語」で切り替えたファイル（上の帯の設定に対する、そのファイルだけの例外）。
// ブラウザには覚えさせない。上の帯を押すと消える
const jaExcept = new Set<string>();
const JA_EXCEPT_EVENT = "icv-ja-except";

/** そのファイルで日本語訳を出すか。切り替えると、そのファイルだけの例外になる */
export function useJaView(path: string): [boolean, (on: boolean) => void] {
  const [all] = useJaAll();
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    addEventListener(JA_EXCEPT_EVENT, f);
    return () => removeEventListener(JA_EXCEPT_EVENT, f);
  }, []);
  const set = (on: boolean) => {
    if (on === all) jaExcept.delete(path);
    else jaExcept.add(path);
    dispatchEvent(new Event(JA_EXCEPT_EVENT));
  };
  return [all !== jaExcept.has(path), set];
}

/** 上の帯の切り替え。ファイルごとの例外は消す */
export function useJaAllToggle(): [boolean, () => void] {
  const [all, setAll] = useJaAll();
  return [
    all,
    () => {
      jaExcept.clear();
      setAll(!all);
      dispatchEvent(new Event(JA_EXCEPT_EVENT));
    },
  ];
}

/** 変わったファイルで、差分（足した行・消した行）の色を出すか（はじめは出す） */
export const useDiffView = () => flag("icv.diffView", true);

/** 差分を左右に分けて出すか（左が変わる前、右が今。はじめは 1 列） */
export const useDiffSplit = () => flag("icv.diffSplit", false);

/** 差分で、変わっていない所をたたむか（「変更だけ」）。選ぶまでは、「Git」の差分はたたみ、ファイルの全部を読む画面（コード・変換）はたたまない */
export const useDiffFold = (initial: boolean) => flag("icv.diffFold", initial);

/** 日本語訳の細かさ */
export const GRAIN_LABEL: Record<JaGrain, string> = { fine: "細かい（1〜3行ごと）", normal: "ふつう（まとまりごと）" };

/** 日本語訳を作るときの細かさ（はじめは細かい）。ファイルの訳・まとめて日本語化で同じものを使う */
export const useJaGrain = () => useStored<JaGrain>("icv.jaGrain", (raw) => (raw === "normal" ? "normal" : "fine"));
