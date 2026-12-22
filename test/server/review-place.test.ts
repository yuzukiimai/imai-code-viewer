// PR/MR の指摘を、今のコードの行に付け直すテスト。
// 本物の GitLab の代わりに、使い捨ての git リポジトリと、偽の glab（test/fixtures/fake-host.mjs）を使う。
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { mapLine, parseHunks } from "../../src/server/changes/diff-parse.ts";
import { call, makeApp, makeFolder, waitFor } from "./helpers.ts";

test("mapLine: 差分で行のずれを数える。変わった行は、出す場所のめやすと、消した行の中の場所", () => {
  // 1 行目の後ろに 2 行足す・5〜6 行目を 1 行に変える・9 行目を消す
  const h = parseHunks("@@ -1,0 +2,2 @@\n+x\n+y\n@@ -5,2 +7 @@\n-a\n-b\n+c\n@@ -9 +9,0 @@\n-z\n");
  assert.deepEqual(mapLine(h, 1), { line: 1 });
  assert.deepEqual(mapLine(h, 2), { line: 4 });
  assert.deepEqual(mapLine(h, 5), { near: 7, removed: { after: 6, index: 0 } });
  assert.deepEqual(mapLine(h, 6), { near: 7, removed: { after: 6, index: 1 } });
  assert.deepEqual(mapLine(h, 7), { line: 8 });
  assert.deepEqual(mapLine(h, 9), { near: 9, removed: { after: 9, index: 0 } });
  assert.deepEqual(mapLine(h, 10), { line: 10 });
});

const BODY = ["function one() {", "  return null;", "}", "", "function two() {", "  return null;", "}", "", "const gone = 1;", "const kept = 2;", "const more = 3;", ""];

test("指摘を今の行に付け直す: 同じ文字の行・名前の変わったファイル・消した行・変わった行。質問は指摘に結びつく", async () => {
  const origin = makeFolder({ "src/old.ts": BODY.join("\n") }, { git: true });
  const g = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd }).toString().trim();
  g(origin, "branch", "-M", "main");
  const base = g(origin, "rev-parse", "HEAD");
  g(origin, "checkout", "-q", "-b", "feat");
  g(origin, "commit", "-q", "--allow-empty", "-m", "はじめ");
  const wrote = g(origin, "rev-parse", "HEAD");
  // 指摘のあと: 先頭に 4 行足す（two の行は one のあった所のそばへ動く）・gone を消す・kept を変える・ファイルの名前を変える
  const next = ["// 1", "// 2", "// 3", "// 4", ...BODY.filter((l) => !l.includes("gone")).map((l) => l.replace("kept = 2", "kept = 20"))];
  renameSync(join(origin, "src/old.ts"), join(origin, "src/new.ts"));
  writeFileSync(join(origin, "src/new.ts"), next.join("\n"));
  g(origin, "add", "-A");
  g(origin, "commit", "-q", "-m", "直す");
  const head = g(origin, "rev-parse", "HEAD");
  g(origin, "update-ref", "refs/merge-requests/7/head", head);
  g(origin, "checkout", "-q", "main");
  const work = mkdtempSync(join(tmpdir(), "icv-clone-"));
  const clone = join(work, "repo");
  g(work, "clone", "-q", origin, clone);

  const env = makeApp();
  const api = (m: string, p: string, b?: unknown) => call(env.app.handler, m, p, b);
  try {
    const at = (body: string, position?: object) => ({ id: body, notes: [{ id: 1, body, author: { name: "花子" }, resolvable: true, resolved: false, ...(position ? { position } : {}) }] });
    const now = { old_path: "src/old.ts", new_path: "src/old.ts", base_sha: base, head_sha: wrote };
    const mr = { iid: 7, title: "直す", author: { name: "花子" }, source_branch: "feat", target_branch: "main", web_url: "https://gitlab.example.com/g/p/-/merge_requests/7", state: "opened" };
    const data = join(env.dataHome, "fake-host.json");
    writeFileSync(
      data,
      JSON.stringify({
        mrList: { open: [mr], merged: [] },
        mrView: { 7: { ...mr, diff_refs: { base_sha: base, head_sha: head } } },
        discussions: {
          7: [
            [
              at("one の return", { ...now, new_line: 2 }),
              at("one の閉じカッコ", { ...now, new_line: 3 }),
              at("two 全体", { ...now, new_line: 7, line_range: { start: { new_line: 5 }, end: { new_line: 7 } } }),
              at("変わった行", { ...now, new_line: 10 }),
              at("消した行", { old_path: "src/old.ts", new_path: "src/new.ts", base_sha: base, head_sha: head, old_line: 9 }),
              at("全体"),
            ],
          ],
        },
      }),
    );
    process.env.ICV_FAKE_HOST_DATA = data;
    const id = (await api("POST", "/api/projects", { path: clone })).body.project.id;
    writeFileSync(join(env.dataHome, "projects", id, "profile.json"), JSON.stringify({ host: "gitlab" }));
    const child = (await api("POST", `/api/projects/${id}/checkouts`, { kind: "request", number: 7 })).body.project;
    const read = async () => {
      const r = await api("GET", `/api/projects/${child.id}/review`);
      assert.equal(r.body.error, undefined);
      return (s: string) => r.body.threads.find((t: { id: string }) => t.id === s);
    };
    let by = await read();

    // 6 行目（今の one の return）は、文字だけで探すと two の return と区別がつかない
    assert.deepEqual([by("one の return").path, by("one の return").line, by("one の return").movedFrom], ["src/new.ts", 6, 2]);
    assert.equal(by("one の閉じカッコ").line, 7);
    assert.deepEqual([by("two 全体").startLine, by("two 全体").line], [9, 11]);
    assert.equal(by("two 全体").snippet, BODY.slice(4, 7).join("\n"));
    // 変わった行は古い指摘。今の、代わりの行のそばに出す
    assert.equal(by("変わった行").outdated, true);
    assert.equal(next[by("変わった行").near - 1], "const kept = 20;");
    // 消した行は、差分の消した行の下に出せる
    const del = by("消した行");
    assert.deepEqual([del.side, del.line, del.path, del.snippet], ["old", 9, "src/new.ts", "const gone = 1;"]);
    const diff = (await api("GET", `/api/projects/${child.id}/changes/file?path=src/new.ts`)).body;
    const rows = (diff.diff ?? diff).removed.find((r: { after: number }) => r.after === del.removed.after);
    assert.equal(rows.lines[del.removed.index], "const gone = 1;");
    // 前後のコード。付け直せたら今のコード、変わった行は指摘したときのコード
    assert.deepEqual(by("one の閉じカッコ").excerpt, { start: 4, lines: next.slice(3, 10), from: 7, to: 7 });
    assert.deepEqual(by("変わった行").excerpt, { start: 7, lines: BODY.slice(6, 12), from: 10, to: 10 });

    // 作業フォルダのコードを変えたら、それにも合わせる（ホストには聞かない）
    writeFileSync(join(child.root, "src/new.ts"), ["// 0", ...next].join("\n"));
    by = await read();
    assert.equal(by("one の return").line, 7);

    // 指摘への質問
    const t = (await api("POST", `/api/projects/${child.id}/threads`, { question: "なぜ?", page: "changes", secLabel: "レビューの指摘（全体へのコメント）", secText: "花子: 全体", review: "全体" })).body.thread;
    assert.equal(t.review, "全体");
    await waitFor(async () => (await api("GET", `/api/projects/${child.id}/threads`)).body.threads.find((x: { id: string; status: string }) => x.id === t.id && x.status === "done"));
  } finally {
    env.close();
    rmSync(origin, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});
