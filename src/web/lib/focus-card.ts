// 質問・メモの札へ移って、少しの間光らせる（一覧から選んだとき・新しく送ったとき）。
// 札がまだ画面に無ければ（ファイルを開いている途中など）、出るまで少し待つ。
// 上の帯の「質問・メモ」をオフにしていたら、オンに戻す（札が出ないと移れないため）。畳んでいた札は開く。
import { unfold } from "./folded.ts";
import { setStored } from "./stored.ts";

/** viewer/preferences.ts の ANNOTATIONS_KEY と同じ（lib から features を読まないよう、ここにも書く） */
const ANNOTATIONS_KEY = "icv.annotations.show";

export function focusCard(id: string, tries = 40) {
  if (tries === 40) {
    if (localStorage.getItem(ANNOTATIONS_KEY) === "0") setStored(ANNOTATIONS_KEY, "1");
    // 畳んでいたら開く
    unfold(id);
  }
  const el = document.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"]`);
  if (el) flash(el);
  else if (tries > 0) setTimeout(() => focusCard(id, tries - 1), 100);
}

/** PR/MR の指摘の札へ移る。コードの中の札だけを探す（「変更」タブから開くときに使うため） */
export function focusReview(id: string, tries = 40) {
  const el = document.querySelector<HTMLElement>(`.code [data-review="${CSS.escape(id)}"]`);
  if (el) flash(el);
  else if (tries > 0) setTimeout(() => focusReview(id, tries - 1), 100);
}

function flash(el: HTMLElement) {
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  el.classList.remove("card-flash");
  void el.offsetWidth; // アニメーションをやり直す
  el.classList.add("card-flash");
}
