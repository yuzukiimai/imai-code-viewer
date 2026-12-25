// タブと分割（ペイン）の並び。画面の部品から切り離した、ただの計算（テストしやすいように）。
// - 並びは「列（左右）→ 列の中のペイン（上下）」の 2 段。ペインは MAX_PANES まで
// - タブの名前（key）: "home"（フォルダのトップ）・"file:<path>"・"map:<地図>"・"mdprev"（Markdown のプレビュー。最後に開いた .md を追う）・"term:<id>"（ターミナル。同じものは 1 つだけ）
// - 仮のタブ（preview）: 開いただけのタブ。ほかを開くと入れ替わる。ダブルクリック（か、そのタブで何かした）で残す
// - URL は、選んでいるペイン（focus）の、選んでいるタブを表す。戻る・進むも、そのペインで動く
export type Pane = { id: string; tabs: string[]; active: string | null; preview: string | null; h: number };
export type Column = { w: number; panes: Pane[] };
export type Layout = { cols: Column[]; focus: string; /** mdprev が出す .md */ mdFollow: string | null; /** ターミナルをしまう（⌘J）前の並び。出すときに戻す */ termSaved?: Column[] | null };

export const MAX_PANES = 6;
export const HOME = "home";
export const MDPREV = "mdprev";
/** ターミナルのタブ */
const TERM = "term:";
export const isTerm = (k: string | null | undefined): k is `term:${string}` => !!k?.startsWith(TERM);
export const termKey = (id: string): `term:${string}` => `term:${id}`;
export const termId = (key: string) => key.slice(TERM.length);
export const termKeys = (l: Layout) => allPanes(l).flatMap((p) => p.tabs.filter(isTerm));
/** ターミナルのタブの名前（シェルの名前）を覚える所 */
export const TERM_NAME_KEY = "icv.termName";
/** 並びの中のターミナルを変える（detail は TermChange） */
export const TERM_EVENT = "icv-term";
export type TermChange =
  | { type: "show"; ids: string[]; /** コードを隠さず、必ず横に */ beside?: boolean }
  | { type: "hide" }
  /** もう無いものを外す・入れ替える */
  | { type: "fix"; drop: string[]; rename?: [from: string, to: string] };
/** ターミナルに入力できるようにする（detail は id） */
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

/** 「ほかを閉じる」「右を閉じる」でも残すタブ（トップ・設計。ターミナルも、動いているものを止めないように残す）。「全部閉じる」では閉じる */
export const KEEP = new Set([HOME, "map:overview"]);
/** .md のプレビューを横に出す・しまう（ファイルの見出しの「横にプレビュー」） */
export const MDSIDE_EVENT = "icv-mdside";
/** 「変更」のタブ（ブランチ・PR/MR を見ているとき） */
export const CHANGES = "map:changes";

/** そのタブがどのペインにも無ければ、最初のペインの先頭に置く（選んでいるタブは変えない。空のペインなら選ぶ） */
export function ensureTab(l0: Layout, key: string): Layout {
  if (allPanes(l0).some((p) => p.tabs.includes(key))) return l0;
  const l = clone(l0);
  const p = allPanes(l).find((x) => !isTerm(x.active)) ?? l.cols[0]!.panes[0]!;
  p.tabs.unshift(key);
  if (!p.active) p.active = key;
  return l;
}
export const closable = (keys: string[]) => keys.filter((k) => !KEEP.has(k) && !isTerm(k));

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
  const k = key ?? from.active;
  const np: Pane = { id: newId(), tabs: k ? [k] : [], active: k ?? null, preview: null, h: 1 };
  if (dir === "right" || dir === "left") l.cols.splice(dir === "right" ? ci + 1 : ci, 0, { w: col.w, panes: [np] });
  else {
    np.h = from.h / 2;
    from.h /= 2;
    col.panes.splice(dir === "down" ? pi + 1 : pi, 0, np);
  }
  l.focus = np.id;
  // 同じターミナルは 1 つだけ。元の場所からは外す（移す）
  const old = isTerm(k) && allPanes(l).find((p) => p !== np && p.tabs.includes(k));
  if (old) return { ...closeTabs(norm(l), old.id, [k!]), focus: np.id };
  return norm(l);
}

/** ターミナルのタブを外す（空いたペインも閉じる） */
export function dropTerms(l: Layout, keys: string[]): Layout {
  for (const k of keys) {
    const p = allPanes(l).find((x) => x.tabs.includes(k));
    if (p) l = closeTabs(l, p.id, [k]);
  }
  return l;
}

/** ターミナルを全部しまう（シェルは動いたまま）。並びを覚えておき、showTerms で戻す */
export function hideTerms(l: Layout): Layout {
  const keys = termKeys(l);
  return keys.length ? { ...dropTerms(l, keys), termSaved: clone(l).cols } : l;
}

/** 覚えた並びに戻す。しまっている間に開いた・閉じたファイルとペインは、今のものに合わせる */
function restore(l: Layout): Layout | null {
  if (!l.termSaved) return null;
  const now = clone(l);
  const used = new Set<string>();
  const cols = l.termSaved.map((c) => ({
    w: c.w,
    panes: c.panes.flatMap((p): Pane[] => {
      const terms = p.tabs.filter(isTerm);
      const cur = paneOf(now, p.id);
      if (cur) {
        used.add(p.id);
        const tabs = [...cur.tabs, ...terms];
        return [{ ...cur, h: p.h, tabs, active: isTerm(p.active) ? p.active : (cur.active ?? tabs[0] ?? null) }];
      }
      return terms.length ? [{ ...p, tabs: terms, active: isTerm(p.active) ? p.active : terms[0]!, preview: null }] : [];
    }),
  }));
  for (const c of now.cols) {
    const panes = c.panes.filter((p) => !used.has(p.id) && p.tabs.length);
    if (panes.length) cols.push({ w: 1, panes });
  }
  const r = { ...now, cols, termSaved: null };
  return allPanes(r).length && allPanes(r).length <= MAX_PANES ? norm(r) : null;
}

/** ターミナル（id の並び）を出す。前にしまった並びがあれば、そこへ。無ければ、選んでいるペインの右に分け、タブにして並べる */
export function showTerms(l0: Layout, ids: string[], beside = false): Layout {
  const keys = ids.map(termKey);
  const fit = (l: Layout) => dropTerms(l, termKeys(l).filter((k) => !keys.includes(k)));
  const back = restore(l0);
  let l = fit(back ?? clone(l0));
  // 下の欄から移すときは、コードを隠さない
  if (beside && back && allPanes(l).every((p) => isTerm(p.active))) l = fit(clone(l0));
  l.termSaved = null;
  const focus = l.focus;
  for (const k of keys) {
    if (termKeys(l).includes(k)) continue;
    const at = allPanes(l).find((p) => p.tabs.some(isTerm)) ?? (focused(l).tabs.length ? null : focused(l));
    if (!at && allPanes(l).length < MAX_PANES) l = { ...split(l, l.focus, "right", k), focus };
    else {
      l = clone(l);
      const p = (at && paneOf(l, at.id)) ?? allPanes(l).at(-1)!;
      p.tabs.push(k);
      p.active ??= k;
    }
  }
  if (!allPanes(l).some((p) => isTerm(p.active))) {
    l = clone(l);
    const p = allPanes(l).find((x) => x.tabs.some(isTerm));
    if (p) p.active = p.tabs.find(isTerm)!;
  }
  return l;
}

/** 開いたターミナルを、そのペインの隣（dir）か、同じペインのタブ（null）に置く。ペインがいっぱいならタブにする */
export function placeTerm(l0: Layout, id: string, paneId: string, dir: "right" | "down" | null): Layout {
  if (dir && allPanes(l0).length < MAX_PANES && paneOf(l0, paneId)) return split(l0, paneId, dir, termKey(id));
  const l = clone(l0);
  const p = paneOf(l, paneId) ?? allPanes(l).at(-1)!;
  p.tabs.splice(p.active ? p.tabs.indexOf(p.active) + 1 : p.tabs.length, 0, termKey(id));
  p.active = termKey(id);
  return l;
}

/** ターミナルのタブを、別のターミナルに入れ替える（サーバーを起動し直して、前のシェルが無いとき） */
export function renameTerm(l0: Layout, from: string, to: string): Layout {
  const l = clone(l0);
  for (const p of allPanes(l)) {
    p.tabs = p.tabs.map((k) => (k === termKey(from) ? termKey(to) : k));
    if (p.active === termKey(from)) p.active = termKey(to);
  }
  return l;
}

/** ターミナルを出しているペインは選ばない（ツリーから開いたファイルが、ターミナルを隠さないように）。ほかにペインが無ければ選ぶ */
export function settle(prev: Layout, l: Layout): Layout {
  if (!isTerm(focused(l).active)) return l;
  const before = paneOf(l, prev.focus);
  const to = before && !isTerm(before.active) ? before : allPanes(l).find((p) => !isTerm(p.active));
  return to ? { ...l, focus: to.id } : l;
}

/** 右のペインで開く（右の列が無ければ、右に分けて作る）。関係する文書を開くとき */
export const OPEN_BESIDE_EVENT = "icv-open-beside";
/** タブの名前（key）をそのまま渡して、右のペインで開く。コードの変換（map:conv:js:<path>）など */
export const OPEN_KEY_BESIDE_EVENT = "icv-open-key-beside";
export function openBeside(l0: Layout, key: string): Layout {
  const f = focused(l0);
  const ci = l0.cols.findIndex((c) => c.panes.some((p) => p.id === f.id));
  const right = l0.cols.slice(ci + 1).flatMap((c) => c.panes).find((p) => !isTerm(p.active));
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

/** 細くなりすぎないように */
export const clampFrac = (frac: number) => Math.max(0.15, Math.min(0.85, frac));

/** 列の幅・ペインの高さを変える（a と b の合計を frac で分ける） */
export function resizeCols(l0: Layout, ci: number, frac: number): Layout {
  const l = clone(l0);
  const a = l.cols[ci - 1];
  const b = l.cols[ci];
  if (!a || !b) return l0;
  const sum = a.w + b.w;
  const f = clampFrac(frac);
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
  const f = clampFrac(frac);
  a.h = sum * f;
  b.h = sum - a.h;
  return l;
}

function parseCols(raw: unknown): Column[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Column[])
    .map((c) => ({
      w: Number(c?.w) || 1,
      panes: (Array.isArray(c?.panes) ? c.panes : [])
        .filter((p) => p && typeof p.id === "string" && Array.isArray(p.tabs))
        .map((p) => {
          // "term" は前の形（ターミナル全部で 1 つのタブ）。今は使わない
          const tabs = [...new Set(p.tabs.filter((k): k is string => typeof k === "string" && k !== "term"))];
          return { id: p.id, tabs, active: tabs.includes(p.active ?? "") ? p.active : (tabs[0] ?? null), preview: tabs.includes(p.preview ?? "") ? p.preview : null, h: Number(p.h) || 1, old: p.tabs.length > 0 && !tabs.length };
        })
        .filter((p) => !p.old)
        .map(({ old: _, ...p }) => p),
    }))
    .filter((c) => c.panes.length)
    .slice(0, MAX_PANES);
}

/** 保存してあった並びを読む。形が合わなければ空 */
export function parseLayout(raw: string | null): Layout {
  try {
    const v = JSON.parse(raw ?? "null") as Layout | null;
    const cols = parseCols(v?.cols);
    if (!v || !cols.length) return emptyLayout();
    const saved = parseCols(v.termSaved);
    const l = norm({ cols, focus: String(v.focus ?? ""), mdFollow: typeof v.mdFollow === "string" ? v.mdFollow : null, termSaved: saved.length ? saved : null });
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
