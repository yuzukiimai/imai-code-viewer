// PR/MR・ブランチを別のタブで開く・元のフォルダに戻る。
// - タブには名前（icv-元の id-pr-12 など）を付け、同じものをもう一度開いたら同じタブを使う
// - 取り出すのを待ってからタブを開くとブラウザに止められるので、先に開いて「取ってきています」と出しておく
import type { ProjectInfo } from "../../../shared/types.ts";
import { navigate } from "../../app/route.ts";

const projectUrl = (id: string) => `/p/${encodeURIComponent(id)}`;

/** タブの名前に使える文字だけにする */
const tabName = (s: string) => `icv-${s.replace(/[^\w.-]+/g, "-")}`;

export async function openInNamedTab(key: string, what: string, make: () => Promise<ProjectInfo>, currentId: string) {
  let tab: Window | null = null;
  let fresh = false;
  try {
    tab = window.open("", tabName(key));
    if (tab && tab.location.href === "about:blank") {
      fresh = true;
      tab.document.title = `${what} を開いています`;
      tab.document.body.style.cssText = "background:#282a36;color:#f8f8f2;font:14px sans-serif;padding:24px";
      tab.document.body.textContent = `${what} を取ってきて、開いています…（十数秒かかることがあります）`;
    }
  } catch {
    // 前に開いたタブ（別の場所を見ている）は、中を書き換えられない。そのまま移る
  }
  try {
    const p = await make();
    if (p.id === currentId) {
      if (fresh) tab?.close();
      return p;
    }
    if (tab && !tab.closed) {
      tab.location.href = projectUrl(p.id);
      tab.focus();
    } else navigate({ page: "project", id: p.id, file: null, lines: null }); // タブを開けなかった（止められた）ときは、このタブで
    return p;
  } catch (e) {
    if (fresh) tab?.close();
    throw e;
  }
}

/** タブの名前（同じ PR/MR・ブランチは同じタブ） */
export const requestTabKey = (parentId: string, n: number) => `${parentId}-r${n}`;
export const branchTabKey = (parentId: string, name: string) => `${parentId}-b-${name}`;

/**
 * 取り出したもののタブから、元のフォルダに戻る。
 * このタブを開いたのが元のフォルダのタブなら、そちらへ移ってこのタブを閉じる。そうでなければ、このタブで元のフォルダを開く
 */
export function backToParent(parentId: string) {
  const url = projectUrl(parentId);
  try {
    const op = window.opener as Window | null;
    if (op && !op.closed && op.location.origin === location.origin && op.location.pathname === url) {
      op.focus();
      window.close();
      setTimeout(() => (location.href = url), 300); // 閉じられなかったときだけ、ここに来る
      return;
    }
  } catch {
    // 開いた元が別の場所を見ている
  }
  location.href = url;
}
