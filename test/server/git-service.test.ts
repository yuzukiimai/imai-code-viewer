// 「Git」タブ（server/git/git-service.ts）のテスト。使い捨てのリポジトリと origin（どちらも手元のフォルダ）だけを使う。
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createFileSource } from "../../src/server/files/file-source.ts";
import { createGitService } from "../../src/server/git/git-service.ts";
import { messagePrompt } from "../../src/server/routes/git.ts";

function repo() {
  const work = mkdtempSync(join(tmpdir(), "icv-git-"));
  const sh = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
  const origin = join(work, "origin.git");
  sh(work, "init", "-q", "--bare", "-b", "develop", origin);
  const setup = (name: string) => {
    const dir = join(work, name);
    sh(work, "clone", "-q", origin, dir);
    for (const [k, v] of [["user.name", "t"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"], ["core.hooksPath", join(dir, ".git/hooks")]]) sh(dir, "config", k!, v!);
    return dir;
  };
  const a = setup("a");
  sh(a, "checkout", "-q", "-B", "develop");
  writeFileSync(join(a, "a.ts"), "one\ntwo\nthree\n");
  writeFileSync(join(a, "old.ts"), "x1\nx2\nx3\nx4\n");
  sh(a, "add", "-A");
  sh(a, "commit", "-q", "-m", "はじめ");
  sh(a, "push", "-q", "-u", "origin", "develop");
  const b = setup("b");
  let events = 0;
  const service = (root: string, checkout = false) =>
    createGitService({ root, isGit: true, checkout, files: createFileSource(root, { isGit: true, maxFileBytes: 1e6, dataHome: join(work, "data") }), emit: () => void events++, onChanged: () => {} });
  return { work, origin, a, b, sh, service, svc: service(a), events: () => events, done: () => rmSync(work, { recursive: true, force: true }) };
}
const names = (s: { files: { path: string; staged: boolean }[] }, staged: boolean) => s.files.filter((f) => f.staged === staged).map((f) => f.path);

test("ステージに入れる・外す。両方に出るファイル・名前の変更・消したもの・記号の入った名前", async () => {
  const r = repo();
  try {
    writeFileSync(join(r.a, "a.ts"), "one\nTWO\nthree\n");
    writeFileSync(join(r.a, "*.ts"), "star\n");
    writeFileSync(join(r.a, "日本 語.md"), "x\n");
    let s = await r.svc.status();
    assert.deepEqual([s.branch, s.upstream, s.ahead, s.behind, s.canPush], ["develop", "origin/develop", 0, 0, false]);
    assert.deepEqual(names(s, false).sort(), ["*.ts", "a.ts", "日本 語.md"].sort());
    // 名前の * は、記号として扱わない
    await r.svc.stage(["*.ts"]);
    assert.deepEqual(names(await r.svc.status(), true), ["*.ts"]);
    await r.svc.stage(["a.ts"]);
    writeFileSync(join(r.a, "a.ts"), "one\nTWO\nTHREE\n");
    s = await r.svc.status();
    assert.ok(names(s, true).includes("a.ts") && names(s, false).includes("a.ts"));
    assert.deepEqual((await r.svc.diff("a.ts", true)).hunks[0]!.lines, [" one", "-two", "+TWO", " three"]);
    assert.deepEqual((await r.svc.diff("a.ts", false)).hunks[0]!.lines, [" one", " TWO", "-three", "+THREE"]);
    assert.deepEqual((await r.svc.diff("日本 語.md", false)).hunks[0]!.lines, ["+x"]);
    // ファイルの全部の行を返す。長すぎれば、変わった所の前後だけ
    for (const [count, whole] of [[100, true], [6000, undefined]] as const) {
      const long = Array.from({ length: count }, (_, i) => `l${i}`);
      writeFileSync(join(r.a, "a.ts"), `${long.join("\n")}\n`);
      await r.svc.stage(["a.ts"]);
      long[count - 10] = "changed";
      writeFileSync(join(r.a, "a.ts"), `${long.join("\n")}\n`);
      const d = await r.svc.diff("a.ts", false);
      assert.deepEqual([d.whole, d.truncated, d.hunks.length, d.hunks[0]!.lines.length], [whole, undefined, 1, whole ? count + 1 : 8]);
    }
    writeFileSync(join(r.a, "a.ts"), "one\nTWO\nthree\n");
    await r.svc.stage(["a.ts"]);
    writeFileSync(join(r.a, "a.ts"), "one\nTWO\nTHREE\n");
    r.sh(r.a, "mv", "old.ts", "new.ts");
    s = await r.svc.status();
    assert.deepEqual(s.files.find((f) => f.path === "new.ts"), { path: "new.ts", oldPath: "old.ts", status: "renamed", staged: true, added: 0, removed: 0 });
    // 名前の変更を外すと、元のファイルも戻る
    await r.svc.unstage(["new.ts"]);
    assert.ok(!r.sh(r.a, "diff", "--cached", "--name-only").includes("old.ts"));
    await r.svc.unstage(null);
    assert.equal((await r.svc.status()).total.staged, 0);
    assert.equal(readFileSync(join(r.a, "a.ts"), "utf8"), "one\nTWO\nTHREE\n", "作業中のファイルは変わらない");
    await assert.rejects(r.svc.stage(["無い.ts"]), /状態が変わっています/);
    assert.equal((await r.svc.diff("無い.ts", false)).gone, true);
    assert.ok(r.events() > 0);
  } finally {
    r.done();
  }
});

test("秘匿ファイルは「全部」に入れず、差分も出さない。Claude に渡す文にも入れない", async () => {
  const r = repo();
  try {
    writeFileSync(join(r.a, ".env"), "TOKEN=dummy-value\n");
    writeFileSync(join(r.a, "b.ts"), "b\n");
    await r.svc.stage(null);
    let s = await r.svc.status();
    assert.deepEqual([names(s, true), names(s, false)], [["b.ts"], [".env"]]);
    assert.equal(s.files.find((f) => f.path === ".env")!.secret, true);
    // 自分で選べば入る
    await r.svc.stage([".env"]);
    s = await r.svc.status();
    assert.ok(names(s, true).includes(".env"));
    const d = await r.svc.diff(".env", true);
    assert.deepEqual([d.secret, d.hunks], [true, []]);
    const m = await r.svc.forMessage();
    assert.ok(m.patch.includes("b.ts") && !m.patch.includes("dummy-value") && !m.patch.includes(".env"));
    assert.match(messagePrompt(m.patch, m.recent), /はじめ/);
  } finally {
    r.done();
  }
});

test("コミット: ステージの分だけ。フックが止めたら、わけを伝えて何も変えない", async () => {
  const r = repo();
  try {
    writeFileSync(join(r.a, "a.ts"), "1\n");
    writeFileSync(join(r.a, "b.ts"), "b\n");
    await assert.rejects(r.svc.commit("x"), /ステージに入っている/);
    await r.svc.stage(["a.ts"]);
    await assert.rejects(r.svc.commit("  "), /メッセージ/);
    const hook = join(r.a, ".git/hooks/pre-commit");
    writeFileSync(hook, "#!/bin/sh\necho 'lint: だめ' >&2\nexit 1\n");
    chmodSync(hook, 0o755);
    const before = r.sh(r.a, "rev-parse", "HEAD");
    await assert.rejects(r.svc.commit("x"), /コミットできません[\s\S]*lint: だめ/);
    assert.equal(r.sh(r.a, "rev-parse", "HEAD"), before);
    rmSync(hook);
    await r.svc.commit("-m で始まる題\n\n# 見出しも残す");
    assert.equal(r.sh(r.a, "log", "-1", "--format=%B"), "-m で始まる題\n\n# 見出しも残す");
    assert.equal(r.sh(r.a, "show", "--name-only", "--format=", "HEAD"), "a.ts");
    const s = await r.svc.status();
    assert.deepEqual([s.ahead, s.canPush, names(s, false)], [1, true, ["b.ts"]]);
  } finally {
    r.done();
  }
});

test("push: 確かめたものだけを送る。分かれていれば断られ、強制しない", async () => {
  const r = repo();
  try {
    r.sh(r.a, "commit", "-q", "--allow-empty", "-m", "2 つ目");
    const plan = await r.svc.pushPlan();
    assert.deepEqual([plan.remote, plan.branch, plan.fresh, plan.shared, plan.count, plan.commits.map((c) => c.subject)], ["origin", "develop", false, true, 1, ["2 つ目"]]);
    r.sh(r.a, "commit", "-q", "--allow-empty", "-m", "3 つ目");
    await assert.rejects(r.svc.push(plan), /変わっています/);
    await r.svc.push(await r.svc.pushPlan());
    assert.equal(r.sh(r.origin, "log", "-1", "--format=%s", "develop"), "3 つ目");
    // ほかの人が進めたあとは、送れない
    r.sh(r.b, "pull", "-q");
    r.sh(r.b, "commit", "-q", "--allow-empty", "-m", "ほかの人");
    r.sh(r.b, "push", "-q");
    r.sh(r.a, "commit", "-q", "--allow-empty", "-m", "自分");
    await assert.rejects(r.svc.push(await r.svc.pushPlan()), /push できません/);
    assert.equal(r.sh(r.origin, "log", "-1", "--format=%s", "develop"), "ほかの人");
  } finally {
    r.done();
  }
});

test("push: origin/develop から作ったブランチは、develop ではなく同じ名前のブランチへ", async () => {
  const r = repo();
  try {
    r.sh(r.a, "checkout", "-q", "-b", "feat/x", "--track", "origin/develop");
    r.sh(r.a, "commit", "-q", "--allow-empty", "-m", "feat");
    const before = r.sh(r.origin, "rev-parse", "develop");
    const plan = await r.svc.pushPlan();
    assert.deepEqual([plan.branch, plan.fresh, plan.shared, plan.count], ["feat/x", true, false, 1]);
    await r.svc.push(plan);
    assert.equal(r.sh(r.origin, "rev-parse", "develop"), before);
    assert.equal(r.sh(r.origin, "log", "-1", "--format=%s", "feat/x"), "feat");
    const s = await r.svc.status();
    assert.deepEqual([s.upstream, s.ahead, s.canPush], ["origin/feat/x", 0, false]);
  } finally {
    r.done();
  }
});

test("pull: そのまま進められるときだけ。分かれている・手元の変更とぶつかるときは、何も変えずに止める", async () => {
  const r = repo();
  try {
    const other = (text: string) => {
      r.sh(r.b, "pull", "-q");
      writeFileSync(join(r.b, "a.ts"), text);
      r.sh(r.b, "commit", "-qam", text.trim());
      r.sh(r.b, "push", "-q");
    };
    other("v2\n");
    assert.deepEqual(await r.svc.pull(), { count: 1 });
    assert.equal(readFileSync(join(r.a, "a.ts"), "utf8"), "v2\n");
    assert.deepEqual(await r.svc.pull(), { count: 0 });
    other("v3\n");
    await r.svc.fetch();
    assert.equal((await r.svc.status()).behind, 1);
    writeFileSync(join(r.a, "a.ts"), "手元\n");
    await assert.rejects(r.svc.pull(), /取り込めません/);
    assert.equal(readFileSync(join(r.a, "a.ts"), "utf8"), "手元\n");
    r.sh(r.a, "commit", "-qam", "手元");
    await assert.rejects(r.svc.pull(), /履歴が分かれています/);
    // 衝突している間は、コミットも pull もしない
    assert.throws(() => r.sh(r.a, "merge", "-q", "origin/develop"));
    const s = await r.svc.status();
    assert.deepEqual([s.conflicts, s.operation], [["a.ts"], "merge"]);
    await assert.rejects(r.svc.commit("x"), /衝突/);
    await assert.rejects(r.svc.pull(), /衝突/);
  } finally {
    r.done();
  }
});

test("取り出したもの・リポジトリの途中のフォルダでは使えない", async () => {
  const r = repo();
  try {
    const co = r.service(r.a, true);
    assert.match((await co.status()).reason!, /元のフォルダ/);
    await assert.rejects(co.stage(null), /元のフォルダ/);
    execFileSync("mkdir", [join(r.a, "sub")]);
    assert.match((await r.service(join(r.a, "sub")).status()).reason!, /途中のフォルダ/);
    assert.ok(existsSync(r.a));
  } finally {
    r.done();
  }
});

test("ブランチと同じ名前のタグがあっても、そのブランチに送る", async () => {
  const r = repo();
  try {
    r.sh(r.a, "tag", "develop");
    r.sh(r.a, "commit", "-q", "--allow-empty", "-m", "2 つ目");
    const plan = await r.svc.pushPlan();
    assert.deepEqual([plan.branch, plan.fresh, plan.shared, plan.count], ["develop", false, true, 1]);
    await r.svc.push(plan);
    assert.equal(r.sh(r.origin, "for-each-ref", "--format=%(refname)", "refs/heads"), "refs/heads/develop");
    assert.equal(r.sh(r.origin, "rev-parse", "refs/heads/develop"), plan.head);
  } finally {
    r.done();
  }
});

test("外したフォルダの中の、git にあるファイルもステージに入る。コミットが無くても外せる。リンクに変えた差分", async () => {
  const r = repo();
  try {
    mkdirSync(join(r.a, "dist"));
    writeFileSync(join(r.a, "dist/x"), "1\n");
    r.sh(r.a, "add", "dist/x");
    writeFileSync(join(r.a, ".gitignore"), "dist/\n");
    r.sh(r.a, "commit", "-q", "-m", "x");
    writeFileSync(join(r.a, "dist/x"), "2\n");
    rmSync(join(r.a, "old.ts"));
    await r.svc.stage(null);
    const s = await r.svc.status();
    assert.deepEqual([names(s, true).sort(), names(s, false)], [[".gitignore", "dist/x", "old.ts"], []]);

    rmSync(join(r.a, "a.ts"));
    symlinkSync("b.ts", join(r.a, "a.ts"));
    const text = (await r.svc.diff("a.ts", false)).hunks.flatMap((h) => h.lines).join("\n");
    assert.ok(text.includes("+b.ts") && !text.includes("/dev/null"), text);

    const n = join(r.work, "new");
    r.sh(r.work, "init", "-q", n);
    writeFileSync(join(n, "f"), "1\n");
    const svc = r.service(n);
    await svc.stage(["f"]);
    writeFileSync(join(n, "f"), "2\n");
    await svc.unstage(["f"]);
    assert.deepEqual([names(await svc.status(), true), readFileSync(join(n, "f"), "utf8")], [[], "2\n"]);
  } finally {
    r.done();
  }
});
