// 機能の地図（mermaid の文字と、箱を押したときの行き先）のテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { featureMapSrc, joinMapSrc, mmText, type MapInput } from "../../src/shared/feature-map.ts";
import type { FeatureInfo } from "../../src/shared/types.ts";

const feat = (id: string, kind: string, order: [string, string][]): FeatureInfo => ({
  id,
  kind,
  kindLabel: kind === "screen" ? "画面" : kind === "start" ? "起動の入口" : "機能",
  kindDesc: "",
  name: id.split(":")[1]!,
  files: order.map(([p]) => p),
  order: order.map(([path, sec]) => ({ path, sec })),
});

const screen = feat("screen:/users", "screen", [
  ["web/routes/users.tsx", "画面"],
  ["web/hooks/use-users.ts", "フック"],
  ["api/users.ts", "URL"],
  ["api/list.service.ts", "仕事の手順"],
  ["web/routes/users.test.tsx", "実例（テスト）"],
]);
const api = feat("feature:users", "feature", [
  ["api/users.ts", "URL"],
  ["api/list.service.ts", "仕事の手順"],
  ["api/repo.ts", "約束"],
  ["api/repo-impl.ts", "実装"],
]);
const start = feat("start:api/main.ts", "start", [
  ["api/main.ts", "入口"],
  ["api/app.ts", "入口から使う"],
]);
const inp = (over: Partial<MapInput> = {}): MapInput => ({
  features: [screen, api, start],
  data: {
    edges: [
      ["web/routes/users.tsx", "web/hooks/use-users.ts", "import"],
      ["api/users.ts", "api/list.service.ts", "import"],
      ["api/list.service.ts", "api/repo.ts", "type"],
      ["api/repo.ts", "api/repo-impl.ts", "impl"],
      ["api/main.ts", "api/app.ts", "import"],
      ["api/app.ts", "api/users.ts", "import"],
    ],
    tableUses: [["api/repo-impl.ts", "users"]],
    starts: [{ path: "api/main.ts", hows: [{ label: "pnpm start", file: "package.json", line: 5 }] }],
  },
  readers: {
    routes: [{ method: "GET", url: "/api/users", kind: "", desc: "", descFrom: "", file: "api/users.ts", line: 3, service: null }],
    tables: [],
    screens: [],
    calls: { "web/hooks/use-users.ts": [{ method: "GET", url: "/api/users", from: "web/hooks/use-users.ts" }] },
    notes: [],
  },
  signals: [
    {
      id: "sse:done",
      kind: "sse",
      kindLabel: "SSE のイベント",
      name: "done",
      label: "SSE のイベント done",
      sends: [{ file: "api/repo-impl.ts", line: 1, text: "writeSSE({ event: DONE" }],
      receives: [{ file: "web/hooks/use-users.ts", line: 1, text: 'addEventListener("done"' }],
      senders: ["api/repo-impl.ts"],
      receivers: ["web/hooks/use-users.ts"],
    },
  ],
  colorOf: (sec) => (sec === "画面" ? "entry" : "work"),
  changed: new Set(["api/list.service.ts"]),
  ...over,
});

test("1 つの機能の地図: 区切りの箱・import・HTTP・データの流れと相手の機能。テストは入れない", () => {
  const m = featureMapSrc(screen, inp());
  assert.ok(!m.src.includes("users.test.tsx"));
  assert.match(m.src, /s0\["<b>画面<\/b>（1）<br\/><small>users\.tsx<\/small>"\]:::entry/);
  // 変わったファイルのある区切りは chg
  assert.match(m.src, /s3\[.*変更 1.*\]:::chg/);
  assert.match(m.src, /s0 -->\|"import して使う/);
  assert.match(m.src, /s1 ==>\|"HTTP で呼ぶ/);
  assert.deepEqual(m.targets.s1, { kind: "files", files: ["web/hooks/use-users.ts"] });
  // データの流れ: 受け取る側だけがこの機能にある → 送る側の機能（六角形）から
  assert.match(m.src, /\(\["SSE のイベント done"\]\):::flow/);
  const peerId = Object.entries(m.targets).find(([, t]) => t.kind === "feature" && t.id === "feature:users")?.[0];
  assert.ok(peerId);
  assert.match(m.src, new RegExp(`${peerId} -\\.->\\|"送る`));
  // 水色の線の linkStyle
  assert.match(m.src, /linkStyle \d+ stroke:#8be9fd/);
});

test("1 つの機能の地図: 型だけは点線、interface ⇄ 実装は紫、テーブルは円柱。起動の入口はコマンドから", () => {
  const m = featureMapSrc(api, inp());
  assert.match(m.src, /s1 -\.->\|"型を使う/);
  assert.match(m.src, /s2 -\.->\|"中身（実装）はこちら/);
  assert.match(m.src, /linkStyle \d+ stroke:#bd93f9/);
  assert.match(m.src, /t\d+\[\("users"\)\]:::table/);
  const s = featureMapSrc(start, inp());
  assert.match(s.src, /h0\(\["pnpm start"\]\):::how/);
  assert.deepEqual(s.targets.h0, { kind: "line", file: "package.json", line: 5 });
});

test("つないだ地図: ファイルの箱は 1 つ。機能をまたぐ線。lite は起動の入口から出る線を省く", () => {
  const m = joinMapSrc(inp());
  // api/users.ts は先に描く「機能」のものになり、画面の枠には出ない
  const own = Object.values(m.targets).filter((t) => t.kind === "files" && t.files.includes("api/users.ts"));
  assert.equal(own.length, 1);
  assert.match(m.src, /subgraph K\d+\["画面"\]/);
  assert.match(m.src, /==>\|"HTTP で呼ぶ/);
  assert.match(m.src, /\[\("users"\)\]:::table/);
  const startBox = Object.entries(m.targets).find(([, t]) => t.kind === "files" && t.files.includes("api/app.ts"))![0];
  const usersBox = Object.entries(m.targets).find(([, t]) => t.kind === "files" && t.files.includes("api/users.ts"))![0];
  assert.match(m.src, new RegExp(`${startBox} -->\\|"import して使う[^|]*\\| ${usersBox}`));
  const lite = joinMapSrc(inp(), true);
  assert.doesNotMatch(lite.src, new RegExp(`${startBox} -->\\|"import して使う[^|]*\\| ${usersBox}`));
});

test("mermaid の文字の中の記号は、文字の参照に直す", () => {
  assert.equal(mmText('a"<b>&#'), "a#quot;#lt;b#gt;#amp;#35;");
});

test("組み立て役がつなぐ所: ファイルの箱 → 組み立て役の六角形（押すとその行）→ 機能の入口の箱", () => {
  const w = { ...feat("worker:w1", "worker", [["api/workers/w1/client.ts", "入口"], ["api/services/receive.ts", "仕事の手順"]]), handoffs: [{ via: "api/container.ts", line: 6, from: "api/services/receive.ts", to: ["api/workers/w1/client.ts"], calls: ["subscribe", "submit"] }] };
  const m = featureMapSrc(w, inp({ features: [w] }));
  assert.match(m.src, /\{\{"container\.ts<br\/><small>〈組み立て役〉6 行目でつなぐ<\/small>"\}\}/);
  assert.match(m.src, /s1 -\.->\|"組み立て役が使う<br\/><small>\.subscribe\(…\)<\/small>"\| v\d+/);
  assert.match(m.src, /v\d+ -\.->\|"受け取ったものを渡す<br\/><small>\.submit\(…\)<\/small>"\| s0/);
  assert.ok(Object.values(m.targets).some((t) => t.kind === "line" && t.file === "api/container.ts" && t.line === 6));
  const j = joinMapSrc(inp({ features: [w] }));
  assert.match(j.src, /〈組み立て役〉6 行目でつなぐ/);
});

test("テーブルへの線は、読み書きの種類を書く（同じ箱のファイルはまとめる。分からなければ「使う」）", () => {
  const m = featureMapSrc(api, inp({ data: { ...inp().data, tableUses: [["api/repo-impl.ts", "users", ["書き換える", "読む"]]] } }));
  assert.match(m.src, /-->\|"テーブルを読む・書き換える"\| t\d+/);
  assert.match(featureMapSrc(api, inp()).src, /"テーブルを使う"/);
});

test("起動の地図: コマンド → 入口 → 組み立て役（役目）→ 登録する URL の六角形（押すとその機能へ）", () => {
  const s = {
    ...start,
    start: {
      hows: [{ label: "pnpm start", file: "package.json", line: 5 }],
      chain: [{ path: "api/main.ts" }, { path: "api/app.ts", role: "URL とルートの対応" }],
      mounts: [{ at: "api/app.ts", line: 7, prefix: "/api/users", file: "api/users.ts", feature: "feature:users" }],
    },
  };
  const m = featureMapSrc(s, inp());
  assert.match(m.src, /c1\["<b>app\.ts<\/b><br\/><small>〈組み立て役〉<\/small><br\/><small>URL とルートの対応<\/small>"\]:::start/);
  assert.match(m.src, /h0 -->\|"このコマンドで動かす"\| c0/);
  assert.match(m.src, /c0 -->\|"import して組み立てる/);
  assert.match(m.src, /m0\{\{"\/api\/users<br\/><small>users<\/small>"\}\}:::peer/);
  assert.match(m.src, /c1 -->\|"URL を登録/);
  assert.deepEqual(m.targets.m0, { kind: "feature", id: "feature:users" });
});

test("起動の地図: 画面の一覧のファイルから、画面の六角形へ（押すとその画面へ）。機能の無い URL は受けるファイルの場所を出す", () => {
  const s = {
    ...start,
    start: {
      hows: [{ label: "pnpm dev", file: "package.json", line: 5 }],
      chain: [{ path: "web/main.tsx" }, { path: "web/src/routeTree.gen.ts" }],
      mounts: [
        { at: "web/src/routeTree.gen.ts", line: 2, prefix: "/posts/:id", file: "web/src/routes/posts.$id.tsx", screen: true, feature: "screen:/posts/:id" },
        { at: "web/main.tsx", line: 3, prefix: "/health", file: "api/routes/health.ts" },
      ],
    },
  };
  const m = featureMapSrc(s, inp());
  assert.match(m.src, /m0\{\{"\/posts\/:id<br\/><small>〈画面〉posts\.\$id\.tsx<\/small>"\}\}:::peer/);
  assert.match(m.src, /c1 -->\|"画面を登録（ファイルの場所で URL が決まる）"\| m0/);
  assert.deepEqual(m.targets.m0, { kind: "feature", id: "screen:/posts/:id" });
  assert.match(m.src, /m1\{\{"\/health<br\/><small>routes\/health\.ts<\/small>"\}\}/);
  assert.deepEqual(m.targets.m1, { kind: "files", files: ["api/routes/health.ts"] });
});

test("1 つの機能の地図: パッケージが 2 つ以上なら枠で分け、箱に層の呼び名を出す", () => {
  const m = featureMapSrc(screen, inp({ frameOf: (f) => f.split("/")[0], archOf: (sec) => (sec === "URL" ? "presentation 層" : undefined) }));
  assert.match(m.src, /subgraph P_web\["web"\]/);
  assert.match(m.src, /subgraph P_api\["api"\]/);
  assert.match(m.src, /<b>URL<\/b>（1）<br\/><small>〈presentation 層〉<\/small>/);
  // 1 つしか無ければ枠は作らない
  assert.doesNotMatch(featureMapSrc(api, inp({ frameOf: () => "api" })).src, /subgraph/);
});
