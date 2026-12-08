// profile.json の下書き（Claude）を作り、確かめ、選んだ項目を profile.json に入れるテスト。偽の claude を使う。
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { checkDraft, mergeProfile, normalizeDraft, repoFacts } from "../../src/server/projects/profile-draft-service.ts";
import { call, makeApp, makeFolder, waitFor } from "./helpers.ts";

let env: ReturnType<typeof makeApp>;
let folder: string;
let id: string;
const api = (m: string, p: string, b?: unknown) => call(env.app.handler, m, p, b);
const profileFile = () => join(env.dataHome, "projects", id, "profile.json");

before(async () => {
  folder = makeFolder({
    "package.json": JSON.stringify({ name: "t", dependencies: { hono: "1" } }),
    "README.md": "# t\n",
    "src/routes/users.ts": 'import { find } from "../services/users.ts";\nexport const h = () => find();\n',
    "src/services/users.ts": "export const find = () => 1;\n",
  });
  env = makeApp();
  id = (await api("POST", "/api/projects", { path: folder })).body.project.id;
  writeFileSync(profileFile(), JSON.stringify({ description: "残す", promptAppend: "x", map: { sections: [{ title: "人が書いた章" }] } }));
});
after(() => {
  env.close();
  rmSync(folder, { recursive: true, force: true });
});

test("フォルダの形: フォルダごとのファイルの数・package.json の依存・文書", () => {
  const files: Record<string, string> = { "package.json": '{"name":"x","dependencies":{"zod":"1"}}', "a/b/c.ts": "", "a/b/d.ts": "", "docs/x.md": "" };
  const t = repoFacts(Object.keys(files), (p) => files[p] ?? null);
  assert.match(t, /a\/ \(2\)/);
  assert.match(t, /package\.json（x）: zod/);
  assert.match(t, /- docs\/x\.md/);
});

test("下書きの形: 作る項目だけ。map は頭の文などだけ。空のものは捨てる", () => {
  const d = normalizeDraft({ description: "d", tours: [{ title: "t" }], glossary: [], map: { intro: "i", sections: [{ title: "s" }] }, layers: [{ pattern: "^a/", name: "a" }] });
  assert.deepEqual(Object.keys(d).sort(), ["description", "layers", "map"]);
  assert.deepEqual(d.map, { intro: "i" });
});

test("重ねる: 選んだ項目だけ。map は章を残す", () => {
  const m = mergeProfile({ a: 1, map: { sections: [1], intro: "old" } }, { layers: [1], map: { intro: "new" }, description: "x" }, ["layers", "map"]);
  assert.deepEqual(m, { a: 1, map: { sections: [1], intro: "new" }, layers: [1] });
});

test("確かめる: 正規表現の誤り・合うファイルの数・対になるテスト・書き方", () => {
  const files: Record<string, string> = { "src/a.ts": "notify(X)", "src/b.ts": "", "tests/a.spec.ts": "" };
  const c = checkDraft(
    {
      layers: [{ pattern: "^src/", name: "src" }, { pattern: "(", name: "bad" }],
      testPairs: [{ src: "^src/(\\w+)\\.ts$", test: "tests/$1.spec.ts" }],
      signals: [{ kind: "k", label: "通知", send: "notify\\((\\w+)\\)", receive: "listen\\((\\w+)\\)" }],
    },
    Object.keys(files),
    (p) => files[p] ?? null,
  );
  const line = (what: string) => c.find((x) => x.what === what);
  assert.equal(line("src")!.note, "2 ファイルに合う");
  assert.equal(line("bad")!.level, "error");
  assert.equal(line("tests/$1.spec.ts")!.note, "テスト 1 個が対になる");
  assert.equal(line("通知 の send")!.level, "ok");
  assert.equal(line("通知 の receive")!.level, "warn");
});

test("Claude に作らせ、確かめ、選んだ項目を入れる。前の profile.json は残す", async () => {
  const r = await api("POST", `/api/projects/${id}/profile-draft`, { model: "sonnet" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const done = await waitFor(async () => {
    const s = (await api("GET", `/api/projects/${id}/profile-draft`)).body;
    return s.job?.status === "done" || s.job?.status === "error" ? s : null;
  });
  assert.equal(done.job.status, "done", done.job.error);
  // 頼みの文にフォルダの形と今の profile が入っている
  const log = readFileSync(env.log, "utf8").trim().split("\n").map((l) => JSON.parse(l)).at(-1);
  assert.match(log.prompt, /src\/ \(2\)/);
  assert.match(log.prompt, /残す/);
  assert.ok(!log.prompt.includes("人が書いた章"));
  assert.deepEqual(Object.keys(done.job.draft).sort(), ["description", "features", "layers", "map"]);
  const lv = (what: string) => done.job.checks.find((c: { what: string }) => c.what === what)?.level;
  assert.equal(lv("入口"), "ok");
  assert.equal(lv("壊れた"), "error");
  assert.equal(lv("無い"), "warn");
  // 下書きを重ねると、機能ができる
  const f = done.job.preview.features.find((x: { kindLabel: string }) => x.kindLabel === "api の機能");
  assert.equal(f.count, 1);
  assert.deepEqual(f.examples, ["users（2）"]);

  const a = await api("POST", `/api/projects/${id}/profile-draft/apply`, { keys: ["description", "map", "nai"] });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  const saved = JSON.parse(readFileSync(profileFile(), "utf8"));
  assert.deepEqual(saved, { promptAppend: "x", map: { sections: [{ title: "人が書いた章" }], intro: "はじめの文" }, description: "テストのプロジェクト" });
  assert.ok(existsSync(join(env.dataHome, "projects", id, "profile.prev.json")));
  // 入れた profile がすぐ効く
  const g = await api("GET", `/api/projects/${id}/map-guide`);
  assert.equal(g.body.guide.intro, "はじめの文");

  assert.equal((await api("POST", `/api/projects/${id}/profile-draft/apply`, { keys: [] })).status, 400);
  const dm = await api("POST", `/api/projects/${id}/profile-draft/dismiss`, {});
  assert.equal(dm.status, 200, JSON.stringify(dm.body));
  assert.equal((await api("GET", `/api/projects/${id}/profile-draft`)).body.job, undefined);
});

test("profile の map.diagram（層の図）: 箱の段と矢印。名前の無い箱・空の段は捨てる", async () => {
  const { parseProfile } = await import("../../src/server/projects/profile.ts");
  const p = parseProfile({
    map: { diagram: { columns: [{ title: "api", rows: [{ boxes: [{ name: "routes", path: "api/routes/", core: true }, { desc: "名前なし" }] }, { arrow: "↓ 使う" }, { boxes: [] }] }, { title: "空", rows: [] }], note: "メモ" } },
  });
  assert.deepEqual(p.map!.diagram, { columns: [{ title: "api", note: undefined, rows: [{ boxes: [{ name: "routes", desc: undefined, path: "api/routes/", core: true }] }, { arrow: "↓ 使う" }] }], note: "メモ" });
  assert.equal(parseProfile({ map: {} }).map!.diagram, undefined);
});
