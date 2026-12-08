// 全体の地図の説明が、比べる元のコードと合っているかを確かめ、直し案を反映するテスト。偽の claude を使う。
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { proseNames } from "../../src/shared/map-guide.ts";
import { call, makeApp, makeFolder, waitFor } from "./helpers.ts";

const MAP = {
  sections: [
    {
      title: "層",
      one: "`hello` を使う",
      body: "`goodbye` と `hello` の話",
      links: [{ path: "src/a.ts", find: "hello" }, { path: "src/nai.ts" }],
      examples: [{ label: "例", pieces: [{ path: "src/a.ts", find: "nothere" }] }],
    },
  ],
};

let env: ReturnType<typeof makeApp>;
let folder: string;
let id: string;
const api = (m: string, p: string, b?: unknown) => call(env.app.handler, m, p, b);
const profile = (map: unknown) => writeFileSync(join(env.dataHome, "projects", id, "profile.json"), JSON.stringify({ map }));

before(async () => {
  folder = makeFolder({ "src/a.ts": "export function hello() {}\n" }, { git: true });
  env = makeApp();
  id = (await api("POST", "/api/projects", { path: folder })).body.project.id;
  profile(MAP);
});
after(() => {
  env.close();
  rmSync(folder, { recursive: true, force: true });
});

test("文の中の名前: `名前` のうち、コードの名前らしいものだけ", () => {
  assert.deepEqual(proseNames("`useAuth()` と `api.users.list` と `src/a.ts` と `ab` と `a b` と `db`"), ["useAuth", "users", "list"]);
});

test("確かめる: 無いファイル・無い目印・無い名前を出す。手元の変更とは比べない", async () => {
  // 手元で goodbye を足しても、比べる元（コミット）には無い
  writeFileSync(join(folder, "src/a.ts"), "export function hello() {}\nexport const goodbye = 1;\n");
  const r = await api("GET", `/api/projects/${id}/map-check`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.ref, /^(main|master)$/);
  assert.deepEqual(
    r.body.problems.map((p: { kind: string; path?: string; find?: string; name?: string }) => `${p.kind}:${p.path ?? ""}:${p.find ?? p.name ?? ""}`),
    ["file:src/nai.ts:", "find:src/a.ts:nothere", "name::goodbye"],
  );
});

test("比べる元が無ければ、そう返す", async () => {
  profile({ ...MAP, baseRef: "nai-branch" });
  const r = await api("GET", `/api/projects/${id}/map-check`);
  assert.match(r.body.error, /nai-branch/);
  profile(MAP);
});

test("直し案: 作る・反映する・元に戻す。元の文と同じ案と、無い id は出さない", async () => {
  await api("POST", `/api/projects/${id}/map-fix`, {});
  const s = await waitFor(async () => {
    const b = (await api("GET", `/api/projects/${id}/map-fix`)).body;
    return b.job?.status === "done" && b;
  });
  assert.deepEqual(s.job.proposals.map((x: { id: string }) => x.id), ["0.body"]);
  assert.equal(s.job.proposals[0].before, MAP.sections[0]!.body);
  await api("POST", `/api/projects/${id}/map-fix/apply`, { id: "0.body" });
  let g = (await api("GET", `/api/projects/${id}/map-guide`)).body;
  assert.equal(g.guide.sections[0].body, "`hello` の話");
  assert.deepEqual(g.fixed, ["0.body"]);
  assert.equal((await api("GET", `/api/projects/${id}/map-fix`)).body.job.proposals.length, 0);
  // profile の文を書き直したら、反映した直しは使わない
  profile({ sections: [{ ...MAP.sections[0], body: "書き直した" }] });
  g = (await api("GET", `/api/projects/${id}/map-guide`)).body;
  assert.equal(g.guide.sections[0].body, "書き直した");
  assert.deepEqual(g.fixed, []);
  profile(MAP);
  await api("POST", `/api/projects/${id}/map-fix/revert`, { id: "0.body" });
  g = (await api("GET", `/api/projects/${id}/map-guide`)).body;
  assert.equal(g.guide.sections[0].body, MAP.sections[0]!.body);
  assert.equal((await api("POST", `/api/projects/${id}/map-fix/revert`, { id: "0.body" })).status, 404);
});
