// ブランチ・PR/MR の取り出し、差分、コメントのテスト。
// 本物の GitHub・GitLab の代わりに、使い捨ての git リポジトリ（origin）と、偽の gh・glab（test/fixtures/fake-host.mjs）を使う。
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { call, makeApp, makeFolder, waitFor } from "./helpers.ts";

const MAIN_A = "export const a = 1;\nexport function hello() {\n  return a;\n}\n// end\n";
const FEAT_A = "export const a = 2;\nexport function hello() {\n  return a;\n}\n";

/** origin（main と feat。feat は PR #12・MR !62 の中身）と、その clone を作る */
function makeRepos() {
  const origin = makeFolder({ "src/a.ts": MAIN_A, "README.md": "# test\n", "package.json": "{}\n", ".gitignore": "node_modules/\n" }, { git: true });
  const g = (cwd: string, ...a: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd }).toString().trim();
  g(origin, "branch", "-M", "main");
  const mainSha = g(origin, "rev-parse", "HEAD");
  g(origin, "checkout", "-q", "-b", "feat");
  writeFileSync(join(origin, "src/a.ts"), FEAT_A);
  writeFileSync(join(origin, "src/b.ts"), "export const b = 1;\n");
  rmSync(join(origin, "README.md"));
  g(origin, "add", "-A");
  g(origin, "commit", "-q", "-m", "feat を足す");
  const featSha = g(origin, "rev-parse", "HEAD");
  g(origin, "update-ref", "refs/pull/12/head", featSha);
  g(origin, "update-ref", "refs/merge-requests/62/head", featSha);
  g(origin, "checkout", "-q", "main");
  const work = mkdtempSync(join(tmpdir(), "icv-clone-"));
  const clone = join(work, "repo");
  g(work, "clone", "-q", origin, clone);
  // 元のフォルダの node_modules（取り出したフォルダから、これを指すリンクを置く）
  mkdirSync(join(clone, "node_modules/x"), { recursive: true });
  writeFileSync(join(clone, "node_modules/x/index.d.ts"), "export {};\n");
  return { origin, work, clone, mainSha, featSha, g };
}

function fakeData(mainSha: string, featSha: string) {
  const pr = { number: 12, title: "feat を足す", author: { login: "taro" }, headRefName: "feat", baseRefName: "main", updatedAt: "2026-12-01T00:00:00Z", url: "https://github.com/o/r/pull/12", isDraft: false, state: "OPEN" };
  const mr = { iid: 62, title: "Draft: feat を足す", author: { name: "花子" }, source_branch: "feat", target_branch: "main", web_url: "https://gitlab.example.com/g/p/-/merge_requests/62", updated_at: "2026-12-01T00:00:00Z", state: "opened" };
  const note = (body: string) => ({ author: { login: "jiro" }, body, createdAt: "2026-12-02T00:00:00Z", url: `https://github.com/o/r/pull/12#${body}` });
  return {
    prList: { open: [pr], merged: [] },
    prView: { 12: { ...pr, body: "説明です", headRefOid: featSha, baseRefOid: mainSha } },
    graphql: {
      12: {
        data: {
          repository: {
            pullRequest: {
              comments: { nodes: [note("全体へのコメント")] },
              reviewThreads: {
                nodes: [
                  { id: "t1", isResolved: false, isOutdated: false, path: "src/a.ts", line: 2, originalLine: 2, diffSide: "RIGHT", comments: { nodes: [note("ここ")] } },
                  { id: "t2", isResolved: true, isOutdated: true, path: "src/a.ts", line: null, originalLine: 5, diffSide: "RIGHT", comments: { nodes: [note("古い")] } },
                  { id: "t3", isResolved: false, isOutdated: false, path: "src/a.ts", line: 5, originalLine: 5, diffSide: "LEFT", comments: { nodes: [note("消した行")] } },
                  { id: "t4", isResolved: false, isOutdated: false, path: "src/b.ts", line: null, originalLine: null, diffSide: "RIGHT", subjectType: "FILE", comments: { nodes: [note("ファイル全体")] } },
                  {
                    id: "t5", isResolved: false, isOutdated: true, path: "src/a.ts", line: null, originalLine: 3, diffSide: "RIGHT",
                    comments: { nodes: [{ ...note("書いたあとに変わった"), originalCommit: { oid: mainSha } }] },
                  },
                ],
              },
            },
          },
        },
      },
    },
    mrList: { open: [mr], merged: [] },
    mrView: { 62: { ...mr, description: "MR の説明", diff_refs: { base_sha: mainSha, head_sha: featSha } } },
    discussions: {
      62: [
        [
          { id: "d1", notes: [{ id: 1, system: true, body: "コミットを足した" }] },
          // main のときの 3 行目（return a;）。今のファイルでも 3 行目にある
          { id: "d2", notes: [{ id: 2, body: "ここ", author: { name: "花子" }, resolvable: true, resolved: true, position: { new_path: "src/a.ts", new_line: 3, head_sha: mainSha } }] },
        ],
        [
          { id: "d3", notes: [{ id: 3, body: "全体", author: { username: "jiro" } }] },
          // main のときの 5 行目（// end）は消えたので、古い指摘
          { id: "d4", notes: [{ id: 4, body: "消えた", author: { name: "花子" }, resolvable: true, resolved: false, position: { new_path: "src/a.ts", new_line: 5, head_sha: mainSha } }] },
        ],
      ],
    },
  };
}

for (const kind of ["github", "gitlab"] as const) {
  describe(`PR/MR（${kind}）`, () => {
    let env: ReturnType<typeof makeApp>;
    let repos: ReturnType<typeof makeRepos>;
    let id: string;
    let childId: string;
    let childRoot: string;
    const api = (m: string, p: string, b?: unknown) => call(env.app.handler, m, p, b);
    const n = kind === "github" ? 12 : 62;
    const key = kind === "github" ? "pr-12" : "mr-62";

    before(async () => {
      repos = makeRepos();
      env = makeApp();
      const data = join(env.dataHome, "fake-host.json");
      writeFileSync(data, JSON.stringify(fakeData(repos.mainSha, repos.featSha)));
      process.env.ICV_FAKE_HOST_DATA = data;
      const r = await api("POST", "/api/projects", { path: repos.clone });
      id = r.body.project.id;
      // remote が手元のフォルダなので、URL では分からない。profile.json で決める
      writeFileSync(join(env.dataHome, "projects", id, "profile.json"), JSON.stringify({ host: kind }));
    });
    after(() => {
      env.close();
      rmSync(repos.origin, { recursive: true, force: true });
      rmSync(repos.work, { recursive: true, force: true });
    });

    test("一覧: PR/MR・ブランチ・今のブランチ", async () => {
      const r = await api("GET", `/api/projects/${id}/refs`);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.host, kind);
      assert.equal(r.body.mark, kind === "github" ? "#" : "!");
      assert.equal(r.body.hostError, undefined);
      assert.deepEqual(r.body.open.map((x: { number: number }) => x.number), [n]);
      assert.equal(r.body.open[0].author, kind === "github" ? "taro" : "花子");
      if (kind === "gitlab") assert.equal(r.body.open[0].draft, true);
      assert.equal(r.body.current, "main");
      assert.deepEqual(r.body.defaultBranch, { name: "main", behind: 0, ahead: 0 });
      const names = r.body.branches.map((b: { name: string }) => b.name);
      assert.ok(names.includes("main") && names.includes("origin/feat"), names.join(","));
      assert.ok(!names.includes("origin/HEAD"));
    });

    test("元のフォルダが既定のブランチに居るときは、差分を出さない", async () => {
      const r = await api("GET", `/api/projects/${id}/changes`);
      assert.equal(r.body.changes, null);
      // 差分が無くても、帯のボタンには今のブランチの名前を出す
      assert.equal((await api("GET", `/api/projects/${id}/branch`)).body.branch, "main");
    });

    test("取り出すと、子のプロジェクトになる", async () => {
      const r = await api("POST", `/api/projects/${id}/checkouts`, { kind: "request", number: n });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      const p = r.body.project;
      childId = p.id;
      childRoot = p.root;
      assert.equal(p.parentId, id);
      assert.equal(p.checkout.key, key);
      assert.equal(p.checkout.headSha, repos.featSha);
      assert.equal(p.checkout.baseSha, repos.mainSha);
      assert.ok(p.root.includes(join("worktrees", id, key)));
      // 今の作業フォルダのブランチは変わらない
      assert.equal(repos.g(repos.clone, "rev-parse", "--abbrev-ref", "HEAD"), "main");
      // 目印の ref ができる
      assert.equal(repos.g(repos.clone, "rev-parse", `refs/icv/${key}`), repos.featSha);
      // node_modules のリンクは置くが、ファイルの一覧には出さない
      assert.ok(lstatSync(join(p.root, "node_modules")).isSymbolicLink());
      const files = (await api("GET", `/api/projects/${childId}/files`)).body.files as string[];
      assert.ok(files.includes("src/b.ts") && !files.includes("README.md"));
      assert.ok(!files.some((f) => f.includes("node_modules")));
    });

    test("フォルダを選ぶ画面の一覧には子を出さず、refs の children に出す", async () => {
      const list = await api("GET", "/api/projects");
      assert.deepEqual(list.body.projects.map((p: { id: string }) => p.id), [id]);
      const r = await api("GET", `/api/projects/${childId}/refs`);
      assert.deepEqual(r.body.children.map((p: { id: string }) => p.id), [childId]);
    });

    test("差分の一覧とコミット", async () => {
      const r = await api("GET", `/api/projects/${childId}/changes`);
      const c = r.body.changes;
      assert.equal(c.baseSha, repos.mainSha);
      assert.equal(c.headSha, repos.featSha);
      assert.equal(c.dirty, 0);
      assert.deepEqual(
        c.files.map((f: { path: string; status: string }) => `${f.status}:${f.path}`),
        ["deleted:README.md", "modified:src/a.ts", "added:src/b.ts"],
      );
      assert.deepEqual(c.commits.map((x: { subject: string }) => x.subject), ["feat を足す"]);
    });

    test("ファイルごとの差分と、変わる前の中身", async () => {
      const d = (await api("GET", `/api/projects/${childId}/changes/file?path=src/a.ts`)).body.diff;
      assert.deepEqual(d.added, [1]);
      assert.deepEqual(d.removed, [
        { after: 0, lines: ["export const a = 1;"], replacedBy: { start: 1, count: 1 } },
        { after: 4, lines: ["// end"] },
      ]);
      const old = await api("GET", `/api/projects/${childId}/changes/old?path=README.md`);
      assert.equal(old.body.text, "# test\n");
      assert.equal((await api("GET", `/api/projects/${childId}/changes/old?path=src/b.ts`)).status, 404);
      assert.equal((await api("GET", `/api/projects/${childId}/changes/file?path=package.json`)).status, 404);
    });

    test("ファイルごとの「何が変わったか」（JS・TS だけ。消したファイルは出さない）", async () => {
      const files = (await api("GET", `/api/projects/${childId}/changes/symbols`)).body.files;
      assert.ok(!("README.md" in files));
      assert.ok(files["src/b.ts"]?.items.length > 0, JSON.stringify(files));
      assert.ok(files["src/b.ts"].items.every((x: { change: string }) => x.change === "add"));
    });

    test("変更のまとめを Claude に作らせる。読む順番は変わったファイルだけ", async () => {
      assert.equal((await api("GET", `/api/projects/${childId}/changes/summary`)).body.summary.status, "none");
      const r = await api("POST", `/api/projects/${childId}/changes/summary`, { model: "claude-haiku-5-5" });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.summary.status, "pending");
      assert.equal((await api("POST", `/api/projects/${childId}/changes/summary`, {})).status, 409);
      const s = await waitFor(async () => {
        const x = (await api("GET", `/api/projects/${childId}/changes/summary`)).body.summary;
        return x.status !== "pending" && x;
      });
      assert.equal(s.status, "done", s.error);
      assert.equal(s.model, "Haiku 5.5");
      assert.equal(s.headSha, repos.featSha);
      assert.equal(s.stale, undefined);
      assert.deepEqual(s.readingOrder.map((e: { path: string }) => e.path), ["src/b.ts", "src/a.ts"]);
      const last = readFileSync(env.log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { prompt: string; args: string[] }).at(-1)!;
      assert.match(last.prompt, /変更のまとめ/);
      assert.match(last.prompt, /```diff\n[\s\S]*\+export const b = 1;/);
      assert.ok(last.args.includes("claude-haiku-5-5"));
      // コミットしていない変更で差分が変わったら「古い」
      const a = join(childRoot, "src/a.ts");
      const before = readFileSync(a, "utf8");
      writeFileSync(a, `${before}// 手で足した\n`);
      assert.ok(await waitFor(async () => (await api("GET", `/api/projects/${childId}/changes/summary`)).body.summary.stale === true));
      writeFileSync(a, before);
      assert.ok(await waitFor(async () => (await api("GET", `/api/projects/${childId}/changes/summary`)).body.summary.stale === undefined));
      // 比べる元が無いフォルダでは作れない
      assert.equal((await api("POST", `/api/projects/${id}/changes/summary`, {})).status, 400);
    });

    test("PR/MR のコメントを読み、今の行に付け直す", async () => {
      const r = await api("GET", `/api/projects/${childId}/review`);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.error, undefined);
      const byBody = (s: string) => r.body.threads.find((t: { notes: { body: string }[] }) => t.notes[0]!.body === s);
      if (kind === "github") {
        assert.equal(r.body.threads.length, 6);
        assert.equal(byBody("全体へのコメント").path, undefined);
        // ファイル全体への指摘は、古いものにしない
        assert.deepEqual([byBody("ファイル全体").path, byBody("ファイル全体").line, byBody("ファイル全体").outdated], ["src/b.ts", undefined, undefined]);
        // 古い指摘でも、書いたときの行のコードが今のファイルにあれば、そこに付ける
        assert.deepEqual([byBody("書いたあとに変わった").line, byBody("書いたあとに変わった").outdated, byBody("書いたあとに変わった").snippet], [3, undefined, "  return a;"]);
        // 変わる前の行への指摘は、比べる元の行のコードを出す
        assert.equal(byBody("消した行").snippet, "// end");
        assert.deepEqual([byBody("ここ").line, byBody("ここ").outdated, byBody("ここ").snippet], [2, undefined, "export function hello() {"]);
        assert.equal(byBody("古い").outdated, true);
        assert.equal(byBody("消した行").side, "old");
      } else {
        // システムの記録は除く。--paginate のページはつなげる
        assert.equal(r.body.threads.length, 3);
        assert.deepEqual([byBody("ここ").line, byBody("ここ").resolved, byBody("ここ").outdated], [3, true, undefined]);
        assert.equal(byBody("ここ").url, "https://gitlab.example.com/g/p/-/merge_requests/62#note_2");
        assert.equal(byBody("消えた").outdated, true);
        assert.equal(byBody("全体").notes[0].author, "jiro");
      }
      // 読んだものは残る
      assert.ok(existsSync(join(env.dataHome, "projects", childId, "review.json")));
    });

    test("Claude への質問に、PR/MR の情報とそのファイルの差分を足す", async () => {
      const lastPrompt = () => readFileSync(env.log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { prompt: string }).at(-1)!.prompt;
      const ask = async (pid: string, body: object) => {
        const t = (await api("POST", `/api/projects/${pid}/threads`, body)).body.thread;
        await waitFor(async () => (await api("GET", `/api/projects/${pid}/threads`)).body.threads.find((x: { id: string; status: string }) => x.id === t.id && x.status === "done"));
        return lastPrompt();
      };
      const p = await ask(childId, { question: "なぜ 2 に?", path: "src/a.ts", startLine: 1 });
      assert.match(p, /<変更の情報>/);
      assert.match(p, new RegExp(`${kind === "github" ? "#12" : "!62"}「`));
      assert.match(p, /- A src\/b\.ts \(\+1 −0\)/);
      assert.match(p, /```diff\n[\s\S]*-export const a = 1;\n\+export const a = 2;/);
      assert.match(p, /質問:\nなぜ 2 に\?$/);
      // 変わっていないファイルへの質問には、差分の文は付けない（一覧は付ける）
      const q = await ask(childId, { question: "これは?", path: "package.json", startLine: 1 });
      assert.match(q, /<変更の情報>/);
      assert.doesNotMatch(q, /```diff/);
      // 既定のブランチに居る元のフォルダでは、何も足さない
      assert.doesNotMatch(await ask(id, { question: "全体は?" }), /<変更の情報>/);
    });

    test("最新に取り直しても、同じ子のプロジェクトのまま", async () => {
      const r = await api("POST", `/api/projects/${childId}/checkout/refresh`, {});
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.project.id, childId);
      assert.equal(r.body.upToDate, true, "新しいコミットが無ければ最新");
    });

    test("ブランチも取り出せる。PR/MR のあるブランチなら PR/MR を開く。元のフォルダが居るブランチなら、元のプロジェクトを返す", async () => {
      const viaPr = await api("POST", `/api/projects/${id}/checkouts`, { kind: "branch", name: "origin/feat" });
      assert.equal(viaPr.status, 200, JSON.stringify(viaPr.body));
      assert.equal(viaPr.body.project.id, childId);
      repos.g(repos.clone, "branch", "-f", "other", "origin/feat");
      const b = await api("POST", `/api/projects/${id}/checkouts`, { kind: "branch", name: "other" });
      assert.equal(b.status, 200, JSON.stringify(b.body));
      assert.equal(b.body.project.checkout.kind, "branch");
      assert.equal(b.body.project.checkout.key, "branch-other");
      const c = (await api("GET", `/api/projects/${b.body.project.id}/changes`)).body.changes;
      assert.equal(c.files.length, 3);
      const main = await api("POST", `/api/projects/${id}/checkouts`, { kind: "branch", name: "main" });
      assert.equal(main.body.project.id, id);
      await api("DELETE", `/api/projects/${b.body.project.id}/checkout?purge=1`);
    });

    test("おかしな入力は断る", async () => {
      assert.equal((await api("POST", `/api/projects/${id}/checkouts`, { kind: "branch", name: "--upload-pack=x" })).status, 400);
      assert.equal((await api("POST", `/api/projects/${id}/checkouts`, { kind: "branch", name: "a..b" })).status, 400);
      assert.equal((await api("POST", `/api/projects/${id}/checkouts`, { kind: "request", number: 0 })).status, 400);
      assert.equal((await api("POST", `/api/projects/${id}/checkouts`, { kind: "x" })).status, 400);
      assert.equal((await api("POST", `/api/projects/${id}/checkouts`, { kind: "request", number: 999 })).status, 502);
      assert.equal((await api("GET", `/api/projects/${id}/review`)).status, 400);
    });

    test("フォルダだけ消すと、データは残り missing になる。purge で全部消える", async () => {
      const r1 = await api("DELETE", `/api/projects/${childId}/checkout`);
      assert.equal(r1.status, 200, JSON.stringify(r1.body));
      const refs = await api("GET", `/api/projects/${id}/refs`);
      assert.equal(refs.body.children[0].missing, true);
      assert.equal((await api("GET", `/api/projects/${childId}/files`)).status, 410);
      assert.ok(existsSync(join(env.dataHome, "projects", childId, "review.json")));

      const r2 = await api("DELETE", `/api/projects/${childId}/checkout?purge=1`);
      assert.equal(r2.status, 200, JSON.stringify(r2.body));
      assert.deepEqual((await api("GET", `/api/projects/${id}/refs`)).body.children, []);
      assert.ok(!existsSync(join(env.dataHome, "projects", childId)));
      assert.throws(() => repos.g(repos.clone, "rev-parse", "--verify", "-q", `refs/icv/${key}`));
      assert.equal(repos.g(repos.clone, "worktree", "list").split("\n").length, 1);
    });
  });
}

describe("元のフォルダがほかのブランチに居るとき", () => {
  test("既定のブランチと分かれた所からの差分を出す。コミットしていない変更も含める", async () => {
    const repos = makeRepos();
    const env = makeApp();
    try {
      repos.g(repos.clone, "checkout", "-q", "-b", "mine", "origin/feat");
      writeFileSync(join(repos.clone, "src/b.ts"), "export const b = 2;\n");
      const id = (await call(env.app.handler, "POST", "/api/projects", { path: repos.clone })).body.project.id;
      const c = (await call(env.app.handler, "GET", `/api/projects/${id}/changes`)).body.changes;
      assert.equal(c.baseSha, repos.mainSha);
      assert.equal(c.baseLabel, "origin/main と分かれた所");
      assert.equal(c.dirty, 1);
      assert.equal(c.files.length, 3);
      assert.equal(readFileSync(join(repos.clone, "src/b.ts"), "utf8"), "export const b = 2;\n");
    } finally {
      env.close();
      rmSync(repos.origin, { recursive: true, force: true });
      rmSync(repos.work, { recursive: true, force: true });
    }
  });
});

describe("フォルダのデータを全部消す", () => {
  test("消えるものを数え、データ・取り出したフォルダ・一覧から全部消す。見ているフォルダには触らない", async () => {
    const repos = makeRepos();
    const env = makeApp();
    const api = (m: string, p: string, b?: unknown) => call(env.app.handler, m, p, b);
    try {
      const data = join(env.dataHome, "fake-host.json");
      writeFileSync(data, JSON.stringify(fakeData(repos.mainSha, repos.featSha)));
      process.env.ICV_FAKE_HOST_DATA = data;
      const id = (await api("POST", "/api/projects", { path: repos.clone })).body.project.id;
      const dir = join(env.dataHome, "projects", id);
      writeFileSync(join(dir, "profile.json"), JSON.stringify({ host: "github" }));
      writeFileSync(join(dir, "threads.json"), JSON.stringify([{}, {}]));
      writeFileSync(join(dir, "notes.json"), JSON.stringify([{}]));
      repos.g(repos.clone, "branch", "-f", "other", "origin/feat");
      const child = await api("POST", `/api/projects/${id}/checkouts`, { kind: "branch", name: "other" });
      assert.equal(child.status, 200, JSON.stringify(child.body));
      assert.ok(existsSync(child.body.project.root));

      const s = await api("GET", `/api/projects/${id}/data`);
      assert.equal(s.status, 200, JSON.stringify(s.body));
      assert.equal(s.body.threads, 2);
      assert.equal(s.body.notes, 1);
      assert.equal(s.body.checkouts, 1);
      assert.ok(s.body.bytes > 0);
      // 取り出したもの（子）は、ここからは消さない
      assert.equal((await api("GET", `/api/projects/${child.body.project.id}/data`)).status, 400);

      const r = await api("DELETE", `/api/projects/${id}/data`);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.deepEqual(r.body.warnings, []);
      assert.deepEqual((await api("GET", "/api/projects")).body.projects, []);
      assert.ok(!existsSync(dir));
      assert.ok(!existsSync(join(env.dataHome, "projects", child.body.project.id)));
      assert.ok(!existsSync(join(env.dataHome, "worktrees", id)));
      assert.equal(repos.g(repos.clone, "worktree", "list").split("\n").length, 1);
      // 見ているフォルダは残る
      assert.equal(readFileSync(join(repos.clone, "src/a.ts"), "utf8"), MAIN_A);
      assert.equal((await api("GET", `/api/projects/${id}/data`)).status, 404);
    } finally {
      env.close();
      rmSync(repos.origin, { recursive: true, force: true });
      rmSync(repos.work, { recursive: true, force: true });
    }
  });

  test("外したフォルダのデータも、一覧に無いフォルダのデータとして消せる。取り出したブランチは元の git で片付ける", async () => {
    const repos = makeRepos();
    const env = makeApp();
    const plain = makeFolder({ "a.ts": "export const a = 1;\n" });
    const api = (m: string, p: string, b?: unknown) => call(env.app.handler, m, p, b);
    try {
      const data = join(env.dataHome, "fake-host.json");
      writeFileSync(data, JSON.stringify(fakeData(repos.mainSha, repos.featSha)));
      process.env.ICV_FAKE_HOST_DATA = data;
      const id = (await api("POST", "/api/projects", { path: repos.clone })).body.project.id;
      writeFileSync(join(env.dataHome, "projects", id, "profile.json"), JSON.stringify({ host: "github" }));
      repos.g(repos.clone, "branch", "-f", "other", "origin/feat");
      const child = await api("POST", `/api/projects/${id}/checkouts`, { kind: "branch", name: "other" });
      assert.equal(child.status, 200, JSON.stringify(child.body));
      const pid = (await api("POST", "/api/projects", { path: plain })).body.project.id;
      writeFileSync(join(env.dataHome, "projects", pid, "notes.json"), JSON.stringify([{}]));
      assert.deepEqual((await api("GET", "/api/orphan-data")).body.orphans, []);

      await api("DELETE", `/api/projects/${id}`);
      await api("DELETE", `/api/projects/${pid}`);
      const o = (await api("GET", "/api/orphan-data")).body.orphans as { id: string; name: string; notes: number; checkouts: number }[];
      assert.deepEqual(o.map((x) => x.id).sort(), [id, pid].sort());
      assert.equal(o.find((x) => x.id === pid)!.notes, 1);
      assert.equal(o.find((x) => x.id === id)!.checkouts, 1);
      assert.equal(o.find((x) => x.id === id)!.name, "repo");

      assert.equal((await api("DELETE", "/api/orphan-data/..%2F..")).status, 404);
      for (const x of [id, pid]) {
        const r = await api("DELETE", `/api/orphan-data/${x}`);
        assert.equal(r.status, 200, JSON.stringify(r.body));
        assert.deepEqual(r.body.warnings, []);
      }
      assert.deepEqual((await api("GET", "/api/orphan-data")).body.orphans, []);
      assert.ok(!existsSync(join(env.dataHome, "projects", pid)));
      assert.ok(!existsSync(join(env.dataHome, "worktrees", id)));
      assert.equal(repos.g(repos.clone, "worktree", "list").split("\n").length, 1);
      assert.ok(existsSync(join(plain, "a.ts")));
    } finally {
      env.close();
      rmSync(plain, { recursive: true, force: true });
      rmSync(repos.origin, { recursive: true, force: true });
      rmSync(repos.work, { recursive: true, force: true });
    }
  });
});

test("最新を取ってくる: 新しいものが無ければ最新、あれば増えた・新しい・消えたブランチを返す", async () => {
  const repos = makeRepos();
  const env = makeApp();
  try {
    const id = (await call(env.app.handler, "POST", "/api/projects", { path: repos.clone })).body.project.id;
    const fetch = async () => (await call(env.app.handler, "POST", `/api/projects/${id}/refs/fetch`, {})).body;
    assert.deepEqual(await fetch(), { upToDate: true, updated: [], added: [], removed: [] });
    // origin で main にコミットを足し、new を作り、feat を消す
    writeFileSync(join(repos.origin, "src/c.ts"), "export const c = 1;\n");
    repos.g(repos.origin, "add", "-A");
    repos.g(repos.origin, "commit", "-q", "-m", "c を足す");
    repos.g(repos.origin, "branch", "new");
    repos.g(repos.origin, "branch", "-D", "feat");
    assert.deepEqual(await fetch(), { upToDate: false, updated: ["main"], added: ["new"], removed: ["feat"] });
    assert.deepEqual(await fetch(), { upToDate: true, updated: [], added: [], removed: [] });
  } finally {
    env.close();
    rmSync(repos.origin, { recursive: true, force: true });
    rmSync(repos.work, { recursive: true, force: true });
  }
});
