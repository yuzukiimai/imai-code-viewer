// profile.json に書いたツアーのテスト。読み取り・今のファイルで行を決める・比べる元に無ければ ⚠・ファイルが無い手順は飛ばす。
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildProfileTours } from "../../src/server/learn/profile-tours.ts";
import { loadProfile } from "../../src/server/projects/profile.ts";

test("profile.json の tours を読む（手順に直接 path を書いてもよい。links の無い手順・手順の無いツアーは捨てる）", () => {
  const dir = mkdtempSync(join(tmpdir(), "icv-pt-"));
  try {
    writeFileSync(
      join(dir, "profile.json"),
      JSON.stringify({
        tours: [
          {
            title: "注文が届くまで",
            desc: "画面から DB まで",
            steps: [
              { title: "受け口", desc: "受け取る", links: [{ path: "a.ts", find: "x", label: "A" }, { path: "b.ts" }], open: 1 },
              { title: "直接", desc: "d", path: "c.ts", find: "y" },
              { title: "無し", desc: "" },
            ],
          },
          { title: "空", steps: [] },
        ],
      }),
    );
    const tours = loadProfile(dir).tours!;
    assert.equal(tours.length, 1);
    assert.deepEqual(tours[0]!.steps.map((s) => [s.title, s.links.map((l) => `${l.path}|${l.find ?? ""}|${l.label}`), s.open]), [
      ["受け口", ["a.ts|x|A", "b.ts||b.ts"], 1],
      ["直接", ["c.ts|y|c.ts"], undefined],
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("今のファイルで目印の行を開き、比べる元に無いものに ⚠ を付け、ファイルが無い手順は飛ばす", async () => {
  const now: Record<string, string> = {
    "src/route.ts": "import x\n\napp.post('/orders', handler)\n",
    "src/service.ts": "export class OrderService {}\n",
  };
  const base: Record<string, string> = { "src/route.ts": "app.post('/orders', handler)\n" };
  const [t] = await buildProfileTours(
    [
      {
        title: "注文",
        overview: "注文を受けてから保存するまで",
        steps: [
          { title: "受け口", desc: "URL を受ける", links: [{ path: "src/route.ts", find: "app.post", label: "受け口" }, { path: "src/service.ts", find: "OrderService", label: "サービス" }] },
          { title: "サービス", desc: "手順", links: [{ path: "src/service.ts", find: "class OrderService", label: "S" }] },
          { title: "消えた", desc: "", links: [{ path: "src/gone.ts", label: "G" }] },
          { title: "目印なし", desc: "", links: [{ path: "src/route.ts", find: "nothing-here", label: "R" }] },
        ],
      },
    ],
    (p) => now[p] ?? null,
    { ref: "main", textOf: async (p) => base[p] ?? null },
  );
  assert.equal(t!.id, "profile-0");
  assert.equal(t!.source, "profile");
  const s = t!.steps!;
  assert.deepEqual(s.map((x) => [x.title, x.path, x.startLine]), [
    ["1. 受け口", "src/route.ts", 3],
    ["⚠ 2. サービス", "src/service.ts", 1],
    ["⚠ 4. 目印なし", "src/route.ts", 1],
  ]);
  assert.match(s[0]!.explanation, /この段階のほかのコード:\n- `src\/service.ts`（サービス。⚠ main で見つかりません）/);
  assert.match(s[1]!.explanation, /main のコードに見つかりません/);
  assert.match(s[2]!.explanation, /今のファイルに見つかりません/);
  assert.match(t!.overview!, /注文を受けてから保存するまで\n\n⚠ 次の段階は、今のブランチにファイルが無いので飛ばしました: 3. 消えた（src\/gone.ts）/);
});
