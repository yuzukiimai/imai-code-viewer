// データの流れ（同じ名前で結ばれた送る側と受け取る側）のテスト（ファイルは手で作った一覧から読む）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { createCodeService } from "../../src/server/code/code-service.ts";
import type { Profile } from "../../src/server/projects/profile.ts";

const service = (m: Record<string, string>, profile: Profile = {}) =>
  createCodeService({
    files: { list: () => Object.keys(m), has: (p) => p in m, read: (p) => (p in m ? { text: m[p]! } : { error: "ない", status: 404 }), listIgnored: () => ({ files: [], capped: false }), listed: () => false, readBytes: () => ({ error: "ない", status: 404 }), locate: () => ({ error: "ない", status: 404 }) },
    profile: () => profile,
  });

test("DB の通知: 定数で送り、文字で受け取っても、値で結ぶ。片方だけのものは出さない", () => {
  const s = service({
    "common/channels.ts": 'export const JOB_DONE = "job_done";\n',
    "api/notify.ts": 'import { JOB_DONE } from "../common/channels.ts";\nawait sql`SELECT pg_notify(${JOB_DONE}, ${id})`;\n',
    "api/listen.ts": 'await client.query("LISTEN job_done");\n',
    "api/lonely.ts": "await sql`SELECT pg_notify('nobody', '')`;\n",
  }).signals();
  assert.deepEqual(s.map((x) => x.id), ["db-notify:job_done"]);
  assert.deepEqual(s[0]!.sends.map((x) => `${x.file}:${x.line}`), ["api/notify.ts:2"]);
  assert.deepEqual(s[0]!.receivers, ["api/listen.ts"]);
});

test("SSE と emit・on: オブジェクトの定数の値で結ぶ。よくある名前（close など）は数えない", () => {
  const s = service({
    "common/events.ts": 'export const EVENTS = { done: "task_done", progress: "task_progress" } as const;\n',
    "api/stream.ts": 'import { EVENTS } from "../common/events.ts";\nawait stream.writeSSE({ data: "", event: EVENTS.done });\nbus.emit("close");\n',
    "web/use-task.ts": 'es.addEventListener("task_done", (e) => {});\nes.addEventListener("click", () => {});\nsock.on("close", () => {});\n',
    "api/worker.ts": 'bus.emit(EVENTS.progress, 1);\n',
    "api/relay.ts": 'import { EVENTS } from "../common/events.ts";\nbus.on(EVENTS.progress, (x) => {});\n',
  }).signals();
  assert.deepEqual(s.map((x) => x.id).sort(), ["event:task_progress", "sse:task_done"]);
});

test("profile の signals: 片方だけでも出し、upTo まで使う側へさかのぼる。kind が同じなら本体のものを置き換える", () => {
  const m = {
    "api/workers/job/worker.ts": 'import { notifyDone } from "../../infra/notify.ts";\nnotifyDone();\n',
    "api/infra/notify.ts": "export const notifyDone = () => sql`SELECT pg_notify(${CH}, '')`;\nconst CH = \"done\";\n",
    "api/infra/listener.ts": 'new PgListener(pool, CH);\nconst CH = "done";\n',
  };
  const profile: Profile = {
    signals: [{ kind: "db-notify", label: "DB の通知", send: "pg_notify\\(\\s*\\$\\{\\s*(\\w+)", receive: "new\\s+PgListener\\([^;]*?,\\s*(\\w+)\\s*\\)", upTo: "/workers/" }],
  };
  const s = service(m, profile).signals();
  assert.equal(s.length, 1);
  assert.deepEqual(s[0]!.senders, ["api/workers/job/worker.ts"]);
  // さかのぼって当たらなければ、書き方のあるファイル
  assert.deepEqual(s[0]!.receivers, ["api/infra/listener.ts"]);
  const one = service({ "a.ts": 'bus.publish("only_send", 1);\n' }, { signals: [{ kind: "pubsub", label: "pub/sub", send: '\\.publish\\(\\s*"(\\w+)"' }] }).signals();
  assert.deepEqual(one.map((x) => [x.id, x.receives.length]), [["pubsub:only_send", 0]]);
});

test("profile の signals: さかのぼるとき、stop と assembly のファイルは通らない（全部につながる、まとめのファイル）", () => {
  const m = {
    "api/infra/notify.ts": "export class Notifier { send() { return sql`SELECT pg_notify(${CH}, '')`; } }\nconst CH = \"done\";\n",
    "api/domain/hub.ts": 'import type { Notifier } from "../infra/notify.ts";\nexport type Tx = { n: Notifier };\n',
    "api/services/send.ts": 'import { Notifier } from "../infra/notify.ts";\nnew Notifier().send();\n',
    "api/services/other.ts": 'import type { Tx } from "../domain/hub.ts";\nexport const f = (t: Tx) => t;\n',
    "api/container.ts": 'import { Notifier } from "./infra/notify.ts";\nexport const n = new Notifier();\n',
    "api/services/boot.ts": 'import { n } from "../container.ts";\nn.send();\n',
  };
  const rule = { kind: "db-notify", label: "DB の通知", send: "pg_notify\\(\\s*\\$\\{\\s*(\\w+)", upTo: "/services/", stop: "/hub\\.ts$" };
  const s = service(m, { signals: [rule], assembly: ["/container\\.ts$"] }).signals();
  assert.deepEqual(s[0]!.senders, ["api/services/send.ts"]);
  const loose = service(m, { signals: [{ ...rule, stop: undefined }] }).signals();
  assert.deepEqual(loose[0]!.senders, ["api/services/boot.ts", "api/services/other.ts", "api/services/send.ts"]);
});

test("さかのぼり: まとめ役を通した使い方（tx.notes.notify(…)）は使う側。interface を受け取って渡すだけのファイルは入れない", () => {
  const m = {
    "api/domain/notes-repo.ts": "export interface INotes {\n  notify(x: string): Promise<void>;\n}\n",
    "api/infra/notes-pg.ts": 'import type { INotes } from "../domain/notes-repo.ts";\nexport class PgNotes implements INotes { notify() { return sql`SELECT pg_notify(${CH}, \'\')`; } }\nconst CH = "done";\n',
    "api/domain/tx.ts": 'import type { INotes } from "./notes-repo.ts";\nexport type TxRepos = { notes: INotes };\n',
    "api/services/save.ts": 'import type { TxRepos } from "../domain/tx.ts";\nexport const save = (tx: TxRepos) => tx.notes.notify("a");\n',
    "api/services/direct.ts": 'import type { INotes } from "../domain/notes-repo.ts";\nexport const d = (n: INotes) => n.notify("b");\n',
    "api/services/pass.ts": 'import type { INotes } from "../domain/notes-repo.ts";\nexport const p = (n: INotes) => ({ n });\n',
  };
  const rule = { kind: "db-notify", label: "DB の通知", send: "pg_notify\\(\\s*\\$\\{\\s*(\\w+)", upTo: "/services/", stop: "/tx\\.ts$" };
  const s = service(m, { signals: [rule] }).signals();
  assert.deepEqual(s[0]!.senders, ["api/services/direct.ts", "api/services/save.ts"]);
});
