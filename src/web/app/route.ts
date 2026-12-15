// 画面の URL。ライブラリは使わず、history API で切り替える。
//   /                          フォルダを選ぶ画面
//   /p/<id>?file=<path>&L=3-5  プロジェクト。開いているファイルと、選んだ行
//   /p/<id>?map=<機能の id>     機能の地図（all: 全部の機能の地図を並べる、join: 全部つないだ地図、join-lite: 起動の入口の線なし）
import { useEffect, useState } from "preact/hooks";

export type Route =
  | { page: "picker" }
  | { page: "project"; id: string; file: string | null; lines: { start: number; end: number } | null; map?: string | null };

export function parseRoute(loc: Pick<Location, "pathname" | "search">): Route {
  const m = loc.pathname.match(/^\/p\/([^/]+)\/?$/);
  if (!m) return { page: "picker" };
  const sp = new URLSearchParams(loc.search);
  const L = sp.get("L")?.match(/^(\d+)(?:-(\d+))?$/);
  const start = L ? Number(L[1]) : 0;
  return {
    page: "project",
    id: decodeURIComponent(m[1]!),
    file: sp.get("file"),
    lines: L ? { start, end: L[2] ? Number(L[2]) : start } : null,
    map: sp.get("map"),
  };
}

export function routeUrl(r: Route): string {
  if (r.page === "picker") return "/";
  const sp = new URLSearchParams();
  if (r.map) sp.set("map", r.map);
  else if (r.file) sp.set("file", r.file);
  if (r.file && r.lines) sp.set("L", r.lines.start === r.lines.end ? `${r.lines.start}` : `${r.lines.start}-${r.lines.end}`);
  const s = sp.toString().replaceAll("%2F", "/");
  return `/p/${encodeURIComponent(r.id)}${s ? `?${s}` : ""}`;
}

const listeners = new Set<() => void>();
/** 今と同じ URL へ移ろうとしたとき（URL は変わらない）に呼ぶ。空のペインで、今の URL の画面を開き直すため（Panes.tsx） */
export const sameRouteListeners = new Set<() => void>();

/** このアプリの中で、いくつ進んだ所に居るか（history.state.icv）。0 なら、戻るとアプリの外へ出る */
const depth = () => Number((history.state as { icv?: unknown } | null)?.icv) || 0;
/** 戻っても、このアプリの中に居られるか（最初に開いたページでは false） */
export const canGoBack = () => depth() > 0;

/** 進める一番先が何歩目か。ブラウザは「進む先があるか」を教えないので、自分で覚える（読み直しても残るよう sessionStorage に） */
const TOP_KEY = "icv.history.top";
const top = () => Number(sessionStorage.getItem(TOP_KEY)) || 0;
const setTop = (n: number) => sessionStorage.setItem(TOP_KEY, String(n));
/** 進む先があるか（新しく開くと、進む先は消える） */
export const canGoForward = () => depth() < top();

/** 戻る・進むを最初からにする。今の画面を「最初に開いたページ」として積み直す。
 * ブラウザの履歴そのものは消せないので、アプリの戻る（ボタン・⌥H・マウス）が、ここより前へ戻らないようにする。
 * 積み直すと、進む先も消える（ブラウザの決まり） */
export function resetHistory() {
  history.pushState({ icv: 0 }, "", location.pathname + location.search);
  setTop(0);
  listeners.forEach((f) => f());
}

export function navigate(r: Route, opts: { replace?: boolean } = {}) {
  const url = routeUrl(r);
  if (url === location.pathname + location.search) {
    sameRouteListeners.forEach((f) => f());
    return;
  }
  if (opts.replace) history.replaceState({ icv: depth() }, "", url);
  else {
    history.pushState({ icv: depth() + 1 }, "", url);
    setTop(depth());
  }
  listeners.forEach((f) => f());
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(location));
  useEffect(() => {
    const update = () => setRoute(parseRoute(location));
    listeners.add(update);
    addEventListener("popstate", update);
    return () => {
      listeners.delete(update);
      removeEventListener("popstate", update);
    };
  }, []);
  return route;
}
