// 処理の流れの「主な流れ」と、まとめのテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { countSteps, flowTotals, mainFlow } from "../../src/shared/flow.ts";
import type { FlowStep } from "../../src/shared/types.ts";

const st = (name: string, path: string, kids: FlowStep[] = [], extra: Partial<FlowStep> = {}): FlowStep => ({ name, path, line: 1, endLine: 2, comment: "", db: [], apis: [], signals: [], children: kids, ...extra });

test("主な流れ: 同じ層の間の関数は飛ばし、その先をつなぐ。テーブルに触るもの・interface 越しのものは残す", () => {
  const tree = st("ルートの処理", "routes/a.ts", [
    st("handler", "routes/b.ts", [st("svc", "services/s.ts", [st("helper", "services/h.ts", [st("repo", "repos/r.ts", [], { via: "Repo", callLine: 99 })], { callLine: 7 }), st("calc", "services/c.ts", [], { db: [{ op: "SELECT（読む）", table: "t", line: 3 }] })], { callLine: 50 })], { callLine: 5 }),
  ]);
  const layer = (p: string) => p.split("/")[0]!;
  const flat = (s: FlowStep, d = 0): string[] => [`${"  ".repeat(d)}${s.name}`, ...s.children.flatMap((c) => flat(c, d + 1))];
  const m = mainFlow(tree, layer)[0]!;
  assert.deepEqual(flat(m), ["ルートの処理", "  svc", "    repo", "    calc"]);
  // 飛ばした handler・helper の中の行ではなく、残した親の中で呼んでいる行
  assert.equal(m.children[0]!.callLine, 5);
  assert.equal(m.children[0]!.children[0]!.callLine, 7);
  assert.equal(countSteps(tree), 6);
});

test("まとめ: テーブル・URL・データの流れを重ねずに集める", () => {
  const db = [{ op: "SELECT（読む）", table: "t", line: 1 }];
  const tree = st("a", "x.ts", [st("b", "y.ts", [], { db }), st("c", "z.ts", [], { db, apis: [{ method: "GET", url: "/u", line: 2 }] })]);
  const t = flowTotals(tree);
  assert.equal(t.db.length, 1);
  assert.deepEqual(t.apis.map((a) => a.url), ["/u"]);
});

test("続けて読む: 呼ばれる順に番号を振り、2 回目は最初の番号を指す", async () => {
  const { readSteps, circled } = await import("../../src/shared/flow.ts");
  const shared = st("shared", "s.ts");
  const tree = st("root", "r.ts", [st("a", "a.ts", [shared]), st("b", "b.ts", [{ ...shared }])]);
  const r = readSteps(tree);
  assert.deepEqual(r.map((x) => `${x.num}:${x.s.name}:${x.parent}:${x.sameAs}`), ["1:root:null:null", "2:a:1:null", "3:shared:2:null", "4:b:1:null", "5:shared:4:3"]);
  assert.equal(circled(3), "③");
  assert.equal(circled(21), "(21)");
});

test("ツアーにする: 上から順のステップ。2 回目は飛ばす。説明にテーブルなどを書く", async () => {
  const { flowTourSteps } = await import("../../src/shared/flow.ts");
  const shared = st("shared", "s.ts", [], { db: [{ op: "SELECT（読む）", table: "t", line: 1 }] });
  const steps = flowTourSteps(st("root", "r.ts", [shared, { ...shared }]), () => "層");
  assert.deepEqual(steps.map((x) => x.title), ["1. root（層）", "2. shared（層）"]);
  assert.match(steps[1]!.explanation, /テーブル: SELECT（読む） t/);
});

test("変わった関数: 範囲の中に足した行か、消した所がある", async () => {
  const { stepChanged } = await import("../../src/shared/flow.ts");
  const s = { line: 10, endLine: 20 };
  assert.equal(stepChanged(s, { status: "modified", added: [21], removed: [] }), false);
  assert.equal(stepChanged(s, { status: "modified", added: [15], removed: [] }), true);
  assert.equal(stepChanged(s, { status: "modified", added: [], removed: [{ after: 12 }] }), true);
  assert.equal(stepChanged(s, { status: "added", added: [], removed: [] }), true);
});
