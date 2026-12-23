// タブと分割（ペイン）の並び。画面の部品から切り離した、ただの計算（テストしやすいように）。
// - 並びは「列（左右）→ 列の中のペイン（上下）」の 2 段。ペインは MAX_PANES まで
// - タブの名前（key）: "home"（フォルダのトップ）・"file:<path>"・"map:<地図>"・"mdprev"（Markdown のプレビュー。最後に開いた .md を追う）・"term"（ターミナル。1 つだけ）
// - 仮のタブ（preview）: 開いただけのタブ。ほかを開くと入れ替わる。ダブルクリック（か、そのタブで何かした）で残す
// - URL は、選んでいるペイン（focus）の、選んでいるタブを表す。戻る・進むも、そのペインで動く
export type Pane = { id: string; tabs: string[]; active: string | null; preview: string | null; h: number };
export type Column = { w: number; panes: Pane[] };
export type Layout = { cols: Column[]; focus: string; /** mdprev が出す .md */ mdFollow: string | null; /** ターミナルをしまう前にあった場所 */ termSpot?: TermSpot | null };
/** pane: ほかのタブと同じペインにあった。それ以外: ターミナルだけの列（col）か、列の中の段。share は幅・高さの割合 */
export type TermSpot = { pane: string } | { col: boolean; ci: number; pi: number; share: number };

export const MAX_PANES = 6;
export const HOME = "home";
export const MDPREV = "mdprev";
export const TERM = "term";
/** ターミナルのタブの名前（選んでいるターミナルのシェルの名前）を覚える所 */
export const TERM_NAME_KEY = "icv.termName";
/** ターミナルのタブを出す・しまう（detail は "show"・"beside"（必ず横に）・"hide"） */
export const TERM_EVENT = "icv-term";
/** ターミナルを横（detail は "right"）・下（"down"）に分けて、もう 1 つ開く。ターミナルを出しているペインの ◫・⊟ */
export const TERM_SPLIT_EVENT = "icv-term-split";
/** ターミナルに入力できるようにする（タブをドラッグで移したあと） */
export const TERM_FOCUS_EVENT = "icv-term-focus";
/** このファイルのタブを残す（detail はパス）。ツリーで同じファイルをもう一度押したとき */
export const PIN_EVENT = "icv-pin";

let seq = 0;
const newId = () => `p${Date.now().toString(36)}${(seq++).toString(36)}`;

export const emptyLayout = (): Layout => {
  const id = newId();
  return { cols: [{ w: 1, panes: [{ id, tabs: [], active: null, preview: null, h: 1 }] }], focus: id, mdFollow: null };
};

export const allPanes = (l: Layout) => l.cols.flatMap((c) => c.panes);
export const paneOf = (l: Layout, id: string) => allPanes(l).find((p) => p.id === id);
export const focused = (l: Layout) => paneOf(l, l.focus) ?? allPanes(l)[0]!;

/** 書き換えるための写し（元の並びは変えない） */
const clone = (l: Layout): Layout => ({ ...l, cols: l.cols.map((c) => ({ ...c, panes: c.panes.map((p) => ({ ...p, tabs: [...p.tabs] })) })) });

/** 幅・高さの割合を、合計が数と同じになるようにならす（閉じたペインの分の余白を残さない） */
function norm(l: Layout): Layout {
  const fix = <T>(xs: T[], get: (x: T) => number, set: (x: T, v: number) => void) => {
    const sum = xs.reduce((a, x) => a + (get(x) || 1), 0);
    for (const x of xs) set(x, ((get(x) || 1) / sum) * xs.length);
  };
  l.cols = l.cols.filter((c) => c.panes.length);
  for (const c of l.cols) fix(c.panes, (p) => p.h, (p, v) => (p.h = v));
  fix(l.cols, (c) => c.w, (c, v) => (c.w = v));
  if (!paneOf(l, l.focus)) l.focus = allPanes(l)[0]!.id;
  return l;
}

/** 選んでいるペインで開く。あれば選ぶ。無ければ仮のタブとして開く（仮のタブがあれば入れ替える） */
export function openTab(l0: Layout, key: string, opt: { pin?: boolean } = {}): Layout {
  const l = clone(l0);
  const p = focused(l);
  if (!p.tabs.includes(key)) {
    // 残すタブとして開くときは、仮のタブを入れ替えない
    const at = !opt.pin && p.preview ? p.tabs.indexOf(p.preview) : -1;
    if (at >= 0) p.tabs[at] = key;
    else p.tabs.splice(p.active ? p.tabs.indexOf(p.active) + 1 : p.tabs.length, 0, key);
    if (!opt.pin) p.preview = key;
  } else if (opt.pin && p.preview === key) p.preview = null;
  p.active = key;
  if (key.startsWith("file:") && /\.(md|markdown)$/i.test(key)) l.mdFollow = key.slice(5);
  return l;
}

/** 仮のタブを残す */
export function pinTab(l0: Layout, paneId: string, key: string): Layout {
  const l = clone(l0);
  const p = paneOf(l, paneId);
  if (p?.preview === key) p.preview = null;
  return l;
}

export function focusPane(l0: Layout, paneId: string): Layout {
  if (l0.focus === paneId || !paneOf(l0, paneId)) return l0;
  return { ...l0, focus: paneId };
}

/** タブを閉じる。選んでいたら、右（無ければ左）のタブを選ぶ。ペインが空になり、ほかにペインがあれば、ペインも閉じる */
export function closeTabs(l0: Layout, paneId: string, keys: string[]): Layout {
  const l = clone(l0);
  const p = paneOf(l, paneId);
  if (!p) return l0;
  const idx = p.active ? p.tabs.indexOf(p.active) : -1;
  p.tabs = p.tabs.filter((k) => !keys.includes(k));
  if (p.preview && !p.tabs.includes(p.preview)) p.preview = null;
  if (p.active && !p.tabs.includes(p.active)) p.active = p.tabs[Math.min(Math.max(idx, 0), p.tabs.length - 1)] ?? null;
  if (!p.tabs.length && allPanes(l).length > 1) return closePane(l, paneId);
  return l;
}

/** 「ほかを閉じる」「右を閉じる」でも残すタブ（トップ・設計）。「全部閉じる」では閉じる */
export const KEEP = new Set([HOME, "map:overview"]);
/** .md のプレビューを横に出す・しまう（ファイルの見出しの「横にプレビュー」） */
export const MDSIDE_EVENT = "icv-mdside";
/** 「変更」のタブ（ブランチ・PR/MR を見ているとき） */
export const CHANGES = "map:changes";

/** そのタブがどのペインにも無ければ、最初のペインの先頭に置く（選んでいるタブは変えない。空のペインなら選ぶ） */
export function ensureTab(l0: Layout, key: string): Layout {
  if (allPanes(l0).some((p) => p.tabs.includes(key))) return l0;
  const l = clone(l0);
  const p = allPanes(l).find((x) => x.active !== TERM) ?? l.cols[0]!.panes[0]!;
  p.tabs.unshift(key);
  if (!p.active) p.active = key;
  return l;
}
export const closable = (keys: string[]) => keys.filter((k) => !KEEP.has(k));

/** ペインを閉じる（中のタブも閉じる）。最後の 1 つは閉じない */
export function closePane(l0: Layout, paneId: string): Layout {
  if (allPanes(l0).length < 2) return closeTabs(l0, paneId, paneOf(l0, paneId)?.tabs ?? []);
  const l = clone(l0);
  for (const c of l.cols) c.panes = c.panes.filter((p) => p.id !== paneId);
  if (l.focus === paneId) {
    // 閉じたペインの隣を選ぶ
    const flat = allPanes(l0);
    const i = flat.findIndex((p) => p.id === paneId);
    l.focus = (flat[i - 1] ?? flat[i + 1])!.id;
  }
  return norm(l);
}

/** 分ける。左右なら新しい列、上下なら同じ列の中。新しいペインで key（無ければ今のタブ）を開き、そこを選ぶ */
export function split(l0: Layout, paneId: string, dir: "left" | "right" | "up" | "down", key?: string | null): Layout {
  if (allPanes(l0).length >= MAX_PANES) return l0;
  const l = clone(l0);
  const ci = l.cols.findIndex((c) => c.panes.some((p) => p.id === paneId));
  if (ci < 0) return l0;
  const col = l.cols[ci]!;
  const pi = col.panes.findIndex((p) => p.id === paneId);
  const from = col.panes[pi]!;
  // ターミナルは 1 つだけ。タブを選んで分けるなら移す。ペインを分けるだけなら、新しいペインにはターミナルの代わりに、
  // 同じペインの近くのタブ（無ければ、選んでいるペインのタブ・トップ）を開く。空のペインにしない
  const near = () => {
    const i = from.tabs.indexOf(TERM);
    const other = [focused(l), ...allPanes(l)].map((p) => p.active).find((a) => a && a !== TERM);
    return from.tabs[i - 1] ?? from.tabs[i + 1] ?? other ?? HOME;
  };
  const k = key ?? (from.active === TERM ? near() : from.active);
  const np: Pane = { id: newId(), tabs: k ? [k] : [], active: k ?? null, preview: null, h: 1 };
  if (dir === "right" || dir === "left") l.cols.splice(dir === "right" ? ci + 1 : ci, 0, { w: col.w, panes: [np] });
  else {
    np.h = from.h / 2;
    from.h /= 2;
    col.panes.splice(dir === "down" ? pi + 1 : pi, 0, np);
  }
  l.focus = np.id;
  if (k === TERM) {
    const old = allPanes(l).find((p) => p !== np && p.tabs.includes(TERM));
    if (old) return { ...closeTabs(norm(l), old.id, [TERM]), focus: np.id };
  }
  return norm(l);
}

const termPane = (l: Layout) => allPanes(l).find((p) => p.tabs.includes(TERM));

/**
 * ターミナルのタブを出す。前にしまった場所があれば、そこへ。無ければ、選んでいるペインの右に分ける。
 * beside: ほかのタブと同じペインには戻さない（下の欄から移すとき。コードを隠さないように）
 */
export function showTerm(l0: Layout, beside = false): Layout {
  const l = clone(l0);
  const addTo = (p: Pane) => {
    if (!p.tabs.includes(TERM)) p.tabs.push(TERM);
    p.active = TERM;
    return l;
  };
  const now = termPane(l);
  if (now) return addTo(now);
  const spot = l.termSpot;
  const same = spot && "pane" in spot && !beside ? paneOf(l, spot.pane) : null;
  if (same) return addTo(same);
  const f = focused(l);
  if (!f.tabs.length) return addTo(f);
  if (allPanes(l).length >= MAX_PANES) return addTo(allPanes(l).at(-1)!);
  if (!spot || "pane" in spot) return { ...split(l, f.id, "right", TERM), focus: l.focus };
  const np: Pane = { id: newId(), tabs: [TERM], active: TERM, preview: null, h: 1 };
  // ほかの合計が n 個ぶんのとき、全体の share になる大きさ
  const size = (n: number) => (spot.share * n) / (1 - spot.share);
  const col = l.cols[spot.ci];
  if (spot.col || !col) l.cols.splice(spot.ci, 0, { w: size(l.cols.reduce((a, c) => a + c.w, 0)), panes: [np] });
  else {
    np.h = size(col.panes.reduce((a, p) => a + p.h, 0));
    col.panes.splice(spot.pi, 0, np);
  }
  return norm(l);
}

/** ターミナルのタブをしまう（シェルは動いたまま） */
export function hideTerm(l: Layout): Layout {
  const p = termPane(l);
  return p ? closeTabs(l, p.id, [TERM]) : l;
}

/**
 * 並びを変えたあとに整える。
 * - ターミナルを出しているペインは選ばない（ツリーから開いたファイルが、ターミナルを隠さないように）。ほかにペインが無ければ選ぶ
 * - ターミナルが無くなったら、あった場所を覚える（次に同じ場所・大きさで出す）
 */
export function settle(prev: Layout, next: Layout): Layout {
  let l = next;
  const was = termPane(prev);
  if (was && !termPane(l)) {
    const ci = prev.cols.findIndex((c) => c.panes.includes(was));
    const col = prev.cols[ci]!;
    const alone = col.panes.length === 1;
    const sum = alone ? prev.cols.reduce((a, c) => a + c.w, 0) : col.panes.reduce((a, p) => a + p.h, 0);
    const share = Math.max(0.1, Math.min(0.9, (alone ? col.w : was.h) / sum));
    l = { ...l, termSpot: was.tabs.length > 1 ? { pane: was.id } : allPanes(prev).length > 1 ? { col: alone, ci, pi: col.panes.indexOf(was), share } : null };
  }
  if (focused(l).active === TERM) {
    const ok = (id: string) => (paneOf(l, id)?.active ?? null) !== TERM && !!paneOf(l, id);
    const to = ok(prev.focus) ? prev.focus : allPanes(l).find((p) => p.active !== TERM)?.id;
    if (to) l = { ...l, focus: to };
  }
  return l;
}

/** 右のペインで開く（右の列が無ければ、右に分けて作る）。関係する文書を開くとき */
export const OPEN_BESIDE_EVENT = "icv-open-beside";
/** タブの名前（key）をそのまま渡して、右のペインで開く。コードの変換（map:conv:js:<path>）など */
export const OPEN_KEY_BESIDE_EVENT = "icv-open-key-beside";
export function openBeside(l0: Layout, key: string): Layout {
  const f = focused(l0);
  const ci = l0.cols.findIndex((c) => c.panes.some((p) => p.id === f.id));
  const right = l0.cols.slice(ci + 1).flatMap((c) => c.panes).find((p) => p.active !== TERM);
  if (!right) return split(l0, f.id, "right", key);
  return openTab(focusPane(l0, right.id), key, { pin: true });
}

/** タブを動かす。同じペインなら並べ替え、ほかのペインなら移す（index の前に入れる。無ければ最後） */
export function moveTab(l0: Layout, fromId: string, key: string, toId: string, index?: number): Layout {
  const l = clone(l0);
  const from = paneOf(l, fromId);
  const to = paneOf(l, toId);
  if (!from || !to || !from.tabs.includes(key)) return l0;
  const old = from.tabs.indexOf(key);
  from.tabs.splice(old, 1);
  let at = index ?? to.tabs.length;
  if (from === to && old < at) at--;
  // 移す先に同じタブがあれば、それを使う
  const dup = to.tabs.indexOf(key);
  if (dup >= 0) to.tabs.splice(dup, 1), dup < at && at--;
  to.tabs.splice(Math.max(0, Math.min(at, to.tabs.length)), 0, key);
  if (from.preview === key) from.preview = null;
  to.active = key;
  if (from !== to && from.active === key) from.active = from.tabs[Math.min(old, from.tabs.length - 1)] ?? null;
  l.focus = to.id;
  if (from !== to && !from.tabs.length) return closePane(l, from.id);
  return l;
}

/** 分割をやめる。全部のペインのタブを、選んでいるペインにまとめる */
export function unsplit(l0: Layout): Layout {
  const f = focused(l0);
  const tabs = [...f.tabs];
  for (const p of allPanes(l0)) for (const k of p.tabs) if (!tabs.includes(k)) tabs.push(k);
  return { cols: [{ w: 1, panes: [{ ...f, tabs, h: 1 }] }], focus: f.id, mdFollow: l0.mdFollow };
}

/** 選んでいるペインの、となりのタブ（⇧← / ⇧→） */
export function neighborTab(l: Layout, step: 1 | -1): string | null {
  const p = focused(l);
  if (!p.tabs.length) return null;
  const i = p.active ? p.tabs.indexOf(p.active) : -1;
  return p.tabs[(i + step + p.tabs.length) % p.tabs.length] ?? null;
}

/** 列の幅・ペインの高さを変える（a と b の合計を frac で分ける） */
export function resizeCols(l0: Layout, ci: number, frac: number): Layout {
  const l = clone(l0);
  const a = l.cols[ci - 1];
  const b = l.cols[ci];
  if (!a || !b) return l0;
  const sum = a.w + b.w;
  const f = Math.max(0.15, Math.min(0.85, frac));
  a.w = sum * f;
  b.w = sum - a.w;
  return l;
}
export function resizeRows(l0: Layout, ci: number, pi: number, frac: number): Layout {
  const l = clone(l0);
  const col = l.cols[ci];
  const a = col?.panes[pi - 1];
  const b = col?.panes[pi];
  if (!a || !b) return l0;
  const sum = a.h + b.h;
  const f = Math.max(0.15, Math.min(0.85, frac));
  a.h = sum * f;
  b.h = sum - a.h;
  return l;
}

function readSpot(s: unknown): TermSpot | null {
  const v = s as { pane?: unknown; col?: unknown; ci?: unknown; pi?: unknown; share?: unknown } | null | undefined;
  if (typeof v?.pane === "string") return { pane: v.pane };
  const n = (x: unknown) => typeof x === "number" && x >= 0;
  return v && n(v.ci) && n(v.pi) && n(v.share) && (v.share as number) < 1 ? { col: !!v.col, ci: v.ci as number, pi: v.pi as number, share: v.share as number } : null;
}

/** 保存してあった並びを読む。形が合わなければ空 */
export function parseLayout(raw: string | null): Layout {
  try {
    const v = JSON.parse(raw ?? "null") as Layout | null;
    if (!v || !Array.isArray(v.cols) || !v.cols.length) return emptyLayout();
    const cols = v.cols
      .map((c) => ({
        w: Number(c.w) || 1,
        panes: (Array.isArray(c.panes) ? c.panes : [])
          .filter((p) => p && typeof p.id === "string" && Array.isArray(p.tabs))
          .map((p) => {
            const tabs = [...new Set(p.tabs.filter((k): k is string => typeof k === "string"))];
            return { id: p.id, tabs, active: tabs.includes(p.active ?? "") ? p.active : (tabs[0] ?? null), preview: tabs.includes(p.preview ?? "") ? p.preview : null, h: Number(p.h) || 1 };
          }),
      }))
      .filter((c) => c.panes.length)
      .slice(0, MAX_PANES);
    if (!cols.length) return emptyLayout();
    const l = norm({ cols, focus: String(v.focus ?? ""), mdFollow: typeof v.mdFollow === "string" ? v.mdFollow : null, termSpot: readSpot(v.termSpot) });
    return settle(l, l);
  } catch {
    return emptyLayout();
  }
}

/** タブの名前 → 画面（URL の file・map） */
export function routeOfKey(key: string): { file: string | null; map: string | null } {
  if (key.startsWith("file:")) return { file: key.slice(5), map: null };
  if (key.startsWith("map:")) return { file: null, map: key.slice(4) };
  return { file: null, map: null };
}
export function keyOfRoute(r: { file: string | null; map?: string | null }): string {
  return r.map ? `map:${r.map}` : r.file ? `file:${r.file}` : HOME;
}
