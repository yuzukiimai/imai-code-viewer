// ターミナルの claude の使用量を伝えるステータスライン（scripts/claude-statusline.mjs）のテスト。設定は一時フォルダで試す。
import assert from "node:assert/strict";
import { execFileSync, execSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { usageStore } from "../../src/server/claude/usage.ts";

const SCRIPT = fileURLToPath(new URL("../../scripts/claude-statusline.mjs", import.meta.url));
const root = mkdtempSync(join(tmpdir(), "icv-status-"));
after(() => rmSync(root, { recursive: true, force: true }));
const T = 2_000_000_000;
const input = (five: number, at = T, seven = 40) =>
  JSON.stringify({ model: { display_name: "M" }, rate_limits: { five_hour: { used_percentage: five, resets_at: at }, seven_day: { used_percentage: seven, resets_at: T + 9000 } } });

test("使用量を伝える。古い値では戻さず、アプリから使った分とは新しいほうを使う", async () => {
  const data = join(root, "data");
  const store = usageStore(data);
  const send = (s: string) => execFileSync(process.execPath, [SCRIPT, data], { input: s, encoding: "utf8" });
  const five = () => store.get()?.fiveHour;
  assert.equal(send(JSON.stringify({ model: {} })), "");
  assert.equal(store.get(), null);
  send(input(10));
  assert.deepEqual(five(), { utilization: 0.1, resetsAt: T });
  assert.equal(store.get()!.sevenDay!.utilization, 0.4);
  send(input(5, T + 2));
  assert.equal(five()!.utilization, 0.1);
  send(input(90, T - 18000));
  assert.equal(five()!.utilization, 0.1);
  send(input(1, T + 18000));
  assert.deepEqual(five(), { utilization: 0.01, resetsAt: T + 18000 });
  // アプリから使うと、その値になり、ターミナルの次の値はそこから
  await new Promise((r) => setTimeout(r, 5));
  store.note({ unifiedWindows: { five_hour: { utilization: 0.95, resetsAt: T + 18000 }, seven_day: { utilization: 0.5, resetsAt: T + 9000 } } });
  assert.equal(five()!.utilization, 0.95);
  send(input(20, T + 18000, 50));
  assert.equal(five()!.utilization, 0.95);
  assert.equal(store.over(0.9, T).length, 1);
  send("こわれた入力");
});

test("設定に入れる・外す。前からのステータスラインは動かし続け、外すと元に戻る", () => {
  const conf = join(root, "it's conf");
  const file = join(conf, "settings.json");
  const run = (mode: string) => execFileSync(process.execPath, [SCRIPT, mode], { env: { ...process.env, CLAUDE_CONFIG_DIR: conf, ICV_HOME: join(root, "it's data") }, encoding: "utf8" });
  const read = () => JSON.parse(readFileSync(file, "utf8"));
  run("install");
  assert.equal(execSync(read().statusLine.command, { input: input(3), encoding: "utf8" }), "");
  assert.equal(usageStore(join(root, "it's data")).get()!.fiveHour!.utilization, 0.03);
  run("uninstall");
  assert.deepEqual(read(), {});

  const before = { model: "x", statusLine: { type: "command", command: `node -pe 'JSON.parse(require("fs").readFileSync(0)).model.display_name + "'"'"'!"'`, padding: 0 } };
  writeFileSync(file, JSON.stringify(before));
  run("install");
  assert.match(run("install"), /もう入っています/);
  assert.equal(read().model, "x");
  assert.equal(read().statusLine.padding, 0);
  assert.equal(execSync(read().statusLine.command, { input: input(3), encoding: "utf8" }), "M'!\n");
  run("uninstall");
  assert.deepEqual(read(), before);

  writeFileSync(file, "{ こわれた");
  assert.throws(() => run("install"));
  assert.equal(readFileSync(file, "utf8"), "{ こわれた");
});
