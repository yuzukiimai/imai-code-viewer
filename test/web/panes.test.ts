// タブと分割の並び（web/features/workspace/panes.ts）のテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  allPanes,
  CHANGES,
  ensureTab,
  closePane,
  closeTabs,
  emptyLayout,
  focused,
  keyOfRoute,
  MAX_PANES,
  moveTab,
  openBeside,
  focusPane as focusPaneOf,
  neighborTab,
  openTab,
  parseLayout,
  pinTab,
  resizeCols,
  resizeRows,
  routeOfKey,
  hideTerm,
  settle,
  showTerm,
  split,
  TERM,
  unsplit,
} from "../../src/web/features/workspace/panes.ts";

test("開くと仮のタブになり、次に開いたものと入れ替わる。残したタブは入れ替わらない", () => {
  let l = openTab(emptyLayout(), "file:a.ts");
  l = openTab(l, "file:b.ts");
  assert.deepEqual(focused(l).tabs, ["file:b.ts"]);
  l = pinTab(l, l.focus, "file:b.ts");
  l = openTab(l, "file:c.ts");
  l = openTab(l, "file:d.ts");
  assert.deepEqual(focused(l).tabs, ["file:b.ts", "file:d.ts"]);
  assert.equal(focused(l).preview, "file:d.ts");
  // もうあるタブを開くと、選ぶだけ
  l = openTab(l, "file:b.ts");
  assert.deepEqual(focused(l).tabs, ["file:b.ts", "file:d.ts"]);
  assert.equal(focused(l).active, "file:b.ts");
  // pin で開くと残る
  l = openTab(l, "file:e.ts", { pin: true });
  assert.equal(focused(l).preview, "file:d.ts");
  assert.deepEqual(focused(l).tabs, ["file:b.ts", "file:e.ts", "file:d.ts"]);
});

test("最後に開いた .md を覚える（プレビューのタブが追う）", () => {
  let l = openTab(emptyLayout(), "file:docs/a.md");
  l = openTab(l, "file:x.ts");
  assert.equal(l.mdFollow, "docs/a.md");
});

test("閉じると右（無ければ左）を選ぶ。空になったペインは、ほかにあれば閉じる", () => {
  let l = emptyLayout();
  for (const k of ["file:a", "file:b", "file:c"]) l = openTab(l, k, { pin: true });
  l = openTab(l, "file:b");
  l = closeTabs(l, l.focus, ["file:b"]);
  assert.equal(focused(l).active, "file:c");
  l = closeTabs(l, l.focus, ["file:c"]);
  assert.equal(focused(l).active, "file:a");
  l = split(l, l.focus, "right");
  assert.equal(allPanes(l).length, 2);
  l = closeTabs(l, l.focus, ["file:a"]);
  assert.equal(allPanes(l).length, 1);
  // 最後のペインは閉じない（空になるだけ）
  l = closeTabs(l, l.focus, ["file:a"]);
  assert.equal(allPanes(l).length, 1);
  assert.equal(focused(l).active, null);
});

test("右・下に分ける。新しいペインを選び、幅・高さは合計が数と同じ", () => {
  let l = openTab(emptyLayout(), "file:a", { pin: true });
  const first = l.focus;
  l = split(l, first, "right");
  assert.equal(l.cols.length, 2);
  assert.notEqual(l.focus, first);
  assert.equal(focused(l).active, "file:a");
  l = split(l, l.focus, "down", "map:all");
  assert.equal(l.cols[1]!.panes.length, 2);
  assert.equal(focused(l).active, "map:all");
  assert.equal(l.cols[1]!.panes.reduce((a, p) => a + p.h, 0), 2);
  l = closePane(l, l.focus);
  assert.equal(l.cols[1]!.panes.length, 1);
  assert.equal(l.cols[1]!.panes[0]!.h, 1);
  // 数の上限
  for (let i = 0; i < 10; i++) l = split(l, l.focus, "right");
  assert.equal(allPanes(l).length, MAX_PANES);
});

test("タブの並べ替えと、ほかのペインへの移動。移して空になったペインは閉じる", () => {
  let l = emptyLayout();
  for (const k of ["a", "b", "c"]) l = openTab(l, k, { pin: true });
  const p1 = l.focus;
  l = moveTab(l, p1, "a", p1, 3);
  assert.deepEqual(focused(l).tabs, ["b", "c", "a"]);
  l = moveTab(l, p1, "a", p1, 0);
  assert.deepEqual(focused(l).tabs, ["a", "b", "c"]);
  l = split(l, p1, "right", "x");
  const p2 = l.focus;
  l = moveTab(l, p1, "b", p2, 0);
  assert.deepEqual(focused(l).tabs, ["b", "x"]);
  assert.equal(l.focus, p2);
  l = moveTab(l, p2, "b", p1);
  l = moveTab(l, p2, "x", p1);
  assert.equal(allPanes(l).length, 1);
  assert.deepEqual(focused(l).tabs, ["a", "c", "b", "x"]);
});

test("分割をやめると、タブを選んでいるペインにまとめる", () => {
  let l = openTab(emptyLayout(), "a", { pin: true });
  l = split(l, l.focus, "right", "b");
  l = split(l, l.focus, "down", "a");
  l = unsplit(l);
  assert.equal(allPanes(l).length, 1);
  assert.deepEqual(focused(l).tabs, ["a", "b"]);
});

test("となりのタブは端で回る", () => {
  let l = emptyLayout();
  for (const k of ["a", "b", "c"]) l = openTab(l, k, { pin: true });
  assert.equal(neighborTab(l, 1), "a");
  assert.equal(neighborTab(l, -1), "b");
});

test("幅を変えても合計は変わらない。端は 15% まで", () => {
  let l = openTab(emptyLayout(), "a");
  l = split(l, l.focus, "right");
  l = resizeCols(l, 1, 0.01);
  assert.ok(Math.abs(l.cols[0]!.w - 0.3) < 1e-9);
  assert.ok(Math.abs(l.cols[0]!.w + l.cols[1]!.w - 2) < 1e-9);
});

test("保存した並びを読む。壊れていれば空。合わない active は直す", () => {
  assert.equal(allPanes(parseLayout("{")).length, 1);
  assert.equal(allPanes(parseLayout(null)).length, 1);
  const l = parseLayout(JSON.stringify({ cols: [{ w: 3, panes: [{ id: "x", tabs: ["a", "a", 1, "b"], active: "z", preview: "b", h: 5 }] }], focus: "nope" }));
  assert.deepEqual(focused(l).tabs, ["a", "b"]);
  assert.equal(focused(l).active, "a");
  assert.equal(focused(l).preview, "b");
  assert.equal(l.focus, "x");
  assert.equal(l.cols[0]!.w, 1);
});

test("タブの名前と URL の行き来", () => {
  assert.deepEqual(routeOfKey("file:src/a.ts"), { file: "src/a.ts", map: null });
  assert.deepEqual(routeOfKey("map:all"), { file: null, map: "all" });
  assert.deepEqual(routeOfKey("home"), { file: null, map: null });
  assert.equal(keyOfRoute({ file: "a.ts", map: null }), "file:a.ts");
  assert.equal(keyOfRoute({ file: null, map: "all" }), "map:all");
  assert.equal(keyOfRoute({ file: null }), "home");
});

test("左・上にも分けられる", () => {
  let l = openTab(emptyLayout(), "a", { pin: true });
  const first = l.focus;
  l = split(l, first, "left", "b");
  assert.equal(l.cols[0]!.panes[0]!.active, "b");
  l = split(l, l.focus, "up", "c");
  assert.deepEqual(l.cols[0]!.panes.map((p) => p.active), ["c", "b"]);
});

test("右のペインで開く。右が無ければ分けて作る", () => {
  let l = openTab(emptyLayout(), "file:a.ts", { pin: true });
  const first = l.focus;
  l = openBeside(l, "file:docs/a.md");
  assert.equal(l.cols.length, 2);
  assert.equal(focused(l).active, "file:docs/a.md");
  l = focusPaneOf(l, first);
  l = openBeside(l, "file:docs/b.md");
  assert.equal(l.cols.length, 2);
  assert.deepEqual(focused(l).tabs, ["file:docs/a.md", "file:docs/b.md"]);
});

test("「変更」のタブは、無ければ最初のペインの先頭に置く（選んでいるタブは変えない）", () => {
  let l = openTab(parseLayout(null), "file:a.ts", { pin: true });
  l = ensureTab(l, CHANGES);
  assert.deepEqual(l.cols[0]!.panes[0]!.tabs.slice(0, 1), [CHANGES]);
  assert.equal(l.cols[0]!.panes[0]!.active, "file:a.ts");
  assert.equal(ensureTab(l, CHANGES), l);
});

const change = (l: ReturnType<typeof emptyLayout>, fn: (x: typeof l) => typeof l) => settle(l, fn(l));
const termPanes = (l: ReturnType<typeof emptyLayout>) => allPanes(l).filter((p) => p.tabs.includes(TERM));

test("ターミナル: 右に分けて出し、選ぶのはコードのペインのまま。開いたファイルもコードのペインに出る", () => {
  let l = openTab(emptyLayout(), "file:a.ts", { pin: true });
  const code = l.focus;
  l = change(l, (x) => showTerm(x));
  assert.deepEqual(l.cols.map((c) => c.panes[0]!.active), ["file:a.ts", TERM]);
  assert.equal(l.focus, code);
  l = change(l, (x) => focusPaneOf(x, termPanes(x)[0]!.id));
  assert.equal(l.focus, code);
  l = change(l, (x) => openBeside(x, "file:b.md"));
  assert.deepEqual(l.cols.map((c) => c.panes[0]!.active), ["file:a.ts", "file:b.md", TERM]);
});

test("ターミナル: しまって出し直すと、同じ場所・同じ大きさに戻る（保存をはさんでも）", () => {
  let l = openTab(emptyLayout(), "file:a.ts", { pin: true });
  l = change(l, (x) => showTerm(x));
  l = change(l, (x) => resizeCols(x, 1, 0.7));
  l = change(l, hideTerm);
  assert.equal(allPanes(l).length, 1);
  l = change(parseLayout(JSON.stringify(l)), (x) => showTerm(x));
  assert.ok(Math.abs(l.cols[1]!.w / (l.cols[0]!.w + l.cols[1]!.w) - 0.3) < 1e-9);
  // 下の段
  l = change(l, (x) => split(x, x.focus, "down", TERM));
  assert.equal(l.cols.length, 1);
  l = change(l, (x) => resizeRows(x, 0, 1, 0.6));
  l = change(change(l, hideTerm), (x) => showTerm(x));
  assert.deepEqual(l.cols[0]!.panes.map((p) => p.active), ["file:a.ts", TERM]);
  assert.ok(Math.abs(l.cols[0]!.panes[1]!.h / 2 - 0.4) < 1e-9);
});

test("ターミナル: ほかのタブと同じペインにあったら、そのペインへ戻す", () => {
  let l = openTab(emptyLayout(), "file:a.ts", { pin: true });
  l = change(l, (x) => showTerm(x));
  l = change(l, unsplit);
  assert.deepEqual(focused(l).tabs, ["file:a.ts", TERM]);
  l = change(l, hideTerm);
  l = change(l, (x) => showTerm(x));
  assert.equal(allPanes(l).length, 1);
  assert.equal(focused(l).active, TERM);
  // 下の欄から移すときは、コードを隠さず横に出す
  l = change(change(l, hideTerm), (x) => showTerm(x, true));
  assert.deepEqual(l.cols.map((c) => c.panes[0]!.active), ["file:a.ts", TERM]);
});

test("ターミナル: いつも 1 つだけ。分けるだけのときは、新しいペインに近くのタブを開く", () => {
  let l = openTab(emptyLayout(), "file:a.ts", { pin: true });
  l = change(l, (x) => showTerm(x));
  l = change(l, (x) => split(x, termPanes(x)[0]!.id, "down"));
  assert.equal(termPanes(l).length, 1);
  assert.equal(focused(l).active, "file:a.ts");
  // 1 つのペインにまとめてから分ける
  let u = change(change(openTab(emptyLayout(), "file:a.ts", { pin: true }), (x) => showTerm(x)), unsplit);
  u = change(u, (x) => showTerm(x));
  u = change(u, (x) => split(x, x.focus, "right"));
  assert.deepEqual(u.cols.map((c) => c.panes[0]!.active), [TERM, "file:a.ts"]);
  assert.equal(focused(u).active, "file:a.ts");
  l = change(l, (x) => split(x, termPanes(x)[0]!.id, "right", TERM));
  assert.equal(termPanes(l).length, 1);
  // ペインがいっぱいなら、最後のペインのタブに
  let m = openTab(emptyLayout(), "file:a.ts", { pin: true });
  while (allPanes(m).length < MAX_PANES) m = split(m, m.focus, "right");
  m = change(m, (x) => showTerm(x));
  assert.equal(allPanes(m).length, MAX_PANES);
  assert.equal(allPanes(m).at(-1)!.active, TERM);
});
