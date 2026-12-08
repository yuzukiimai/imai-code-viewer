// git diff の出力を読む関数のテスト（git は呼ばない）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHunks, parseLog, parseNameStatus, parseNumstat, toFileDiff } from "../../src/server/changes/diff-parse.ts";

test("--name-status -z を読む。名前が変わったものは元の名前を持つ", () => {
  const out = ["M", "src/a.ts", "A", "src/b.ts", "R087", "old.ts", "new.ts", "D", "README.md", ""].join("\0");
  assert.deepEqual(parseNameStatus(out), [
    { status: "modified", path: "src/a.ts" },
    { status: "added", path: "src/b.ts" },
    { status: "renamed", oldPath: "old.ts", path: "new.ts" },
    { status: "deleted", path: "README.md" },
  ]);
});

test("--numstat -z を読む。バイナリは - で出る", () => {
  const out = ["3\t1\tsrc/a.ts", "-\t-\timg.png", "2\t0\t", "old.ts", "new.ts", ""].join("\0");
  const m = parseNumstat(out);
  assert.deepEqual(m.get("src/a.ts"), { added: 3, removed: 1, binary: false });
  assert.deepEqual(m.get("img.png"), { added: 0, removed: 0, binary: true });
  assert.deepEqual(m.get("new.ts"), { added: 2, removed: 0, binary: false });
});

test("かたまりから、足した行と消した行の位置を出す", () => {
  const text = [
    "diff --git a/x b/x",
    "@@ -2 +2 @@",
    "-old two",
    "+new two",
    "@@ -5,2 +4,0 @@",
    "-gone five",
    "-gone six",
    "@@ -0,0 +8,2 @@",
    "+added eight",
    "+added nine",
    "\\ No newline at end of file",
  ].join("\n");
  const d = toFileDiff("x", "modified", parseHunks(text));
  assert.deepEqual(d.added, [2, 8, 9]);
  assert.deepEqual(d.removed, [
    { after: 1, lines: ["old two"], replacedBy: { start: 2, count: 1 } },
    // 足した行の無いかたまり: newStart（4）は消した所の直前の行
    { after: 4, lines: ["gone five", "gone six"] },
  ]);
});

test("先頭の行を消したときは、0 の後ろ（ファイルの先頭）に出す", () => {
  const d = toFileDiff("x", "modified", parseHunks("@@ -1 +0,0 @@\n-first\n"));
  assert.deepEqual(d.removed, [{ after: 0, lines: ["first"] }]);
});

test("git log の書式を読む", () => {
  assert.deepEqual(parseLog("abc\x1fたろう\x1f2026-12-01T00:00:00+09:00\x1f直す\n"), [
    { sha: "abc", author: "たろう", date: "2026-12-01T00:00:00+09:00", subject: "直す" },
  ]);
});
