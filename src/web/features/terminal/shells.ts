// ターミナルを開く・選ぶ（画面のどこからでも。xterm.js は読み込まない）
import { api } from "../../api/client.ts";
import { setStored } from "../../lib/stored.ts";
import { TERM_FOCUS_EVENT } from "../workspace/panes.ts";

/** 前の大きさ（桁 x 行）。初めから近い大きさで開く（開いてすぐ大きさが変わると、シェルの初めの表示が乱れる） */
export const SIZE_KEY = "icv.termSize";
const lastSize = (): [number, number] => {
  const [c, r] = (localStorage.getItem(SIZE_KEY) ?? "").split("x").map(Number);
  return c && r ? [c, r] : [80, 24];
};
/** 選んでいる（文字を打つ）ターミナルを覚える所 */
export const activeKey = (project: string) => `icv.termActive.${project}`;

export const openShell = (project: string) => api.openTerminal(project, ...lastSize());
export const endShells = (ids: string[]) => {
  for (const id of ids) api.closeTerminal(id).catch(() => {});
};
/** 動いているターミナルの id（選んでいるものを先頭に）。無ければ 1 つ開く */
export async function liveShells(project: string): Promise<string[]> {
  const ids = (await api.terminals(project)).map((t) => t.id);
  if (!ids.length) ids.push((await openShell(project)).id);
  if (!ids.includes(localStorage.getItem(activeKey(project)) ?? "")) setStored(activeKey(project), ids[0]!);
  return ids;
}
/** そのターミナルに打てるようにする */
export function focusShell(project: string, id: string) {
  setStored(activeKey(project), id);
  window.dispatchEvent(new CustomEvent(TERM_FOCUS_EVENT, { detail: id }));
}
