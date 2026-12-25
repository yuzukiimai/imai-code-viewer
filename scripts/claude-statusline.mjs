// ターミナルで動かした claude の使用量を、アプリに伝える（Claude Code のステータスラインとして動く）。
// - Claude Code は、返事が来るたびにステータスラインのコマンドを動かし、使用量（rate_limits）を標準入力で渡す。
//   それを <保存データ>/usage-terminal.json に書く（読むのは src/server/claude/usage.ts）。通信はせず、使用率とリセットの時刻のほかは書かない
// - 前からのステータスラインがあれば、同じ入力を渡して動かし、その出力をそのまま出す
// - 入れる: pnpm usage:on、外す: pnpm usage:off（~/.claude/settings.json の statusLine だけを変える）
// claude を動かしたフォルダの node で動くので、古い Node でも動くよう .ts にせず、依存も使わない。
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SELF = fileURLToPath(import.meta.url);
const [mode, ...rest] = process.argv.slice(2);

const QUIET_MS = 10 * 60_000;

const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

/**
 * 前の値と、新しく渡された値の、新しいほう。止まっていた claude は、モードの切り替えなどで古い値を渡してくることがある。
 * 使用率は同じ枠の中では減らないので、枠（リセットの時刻）が新しいか、同じ枠で値が大きいときだけ替える
 * リセットの時刻が前の枠になるのは、別のアカウントに切り替えたときなので、前の値がしばらく更新されていなければ替える
 */
function newer(old, given, quiet) {
  if (!given || typeof given.used_percentage !== "number") return old ?? null;
  const next = { utilization: given.used_percentage / 100, resetsAt: Number(given.resets_at) || 0 };
  if (!old) return next;
  // 同じ枠でも、時刻は少しずれることがある
  if (Math.abs(next.resetsAt - old.resetsAt) <= 60) return next.utilization > old.utilization ? next : old;
  return next.resetsAt > old.resetsAt || (quiet && next.resetsAt > Date.now() / 1000) ? next : old;
}

function save(dataHome, input) {
  const limits = JSON.parse(input).rate_limits;
  if (!limits) return;
  const file = join(dataHome, "usage-terminal.json");
  const last = [readJson(file), readJson(join(dataHome, "usage.json"))].filter((x) => x?.at).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
  const quiet = !!last && Date.now() - Date.parse(last.at) > QUIET_MS;
  const next = { fiveHour: newer(last?.fiveHour, limits.five_hour, quiet), sevenDay: newer(last?.sevenDay, limits.seven_day, quiet) };
  // 変わっていなければ書かない
  if (last && JSON.stringify(next) === JSON.stringify({ fiveHour: last.fiveHour ?? null, sevenDay: last.sevenDay ?? null })) return;
  mkdirSync(dataHome, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ ...next, at: new Date().toISOString() }));
  renameSync(tmp, file);
}

if (mode === "install" || mode === "uninstall") setup(mode === "install");
else {
  // mode: 保存データの場所。rest[0]: 前からのステータスラインのコマンド
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  const input = Buffer.concat(chunks).toString("utf8");
  try {
    save(mode, input);
  } catch {
    // 使用量を伝えられなくても、claude の表示は邪魔しない
  }
  if (rest[0]) {
    const p = spawn(rest[0], { shell: true, stdio: ["pipe", "inherit", "inherit"] });
    p.on("error", () => {});
    p.on("exit", (code) => (process.exitCode = code ?? 1));
    p.stdin.on("error", () => {});
    p.stdin.end(input);
  }
}

function setup(on) {
  const file = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "settings.json");
  const settings = existsSync(file) ? readJson(file) : {};
  if (!settings || typeof settings !== "object") {
    console.error(`${file} を読めないので、何も変えていません`);
    process.exit(1);
  }
  const q = (s) => `'${s.replaceAll("'", `'\\''`)}'`;
  const line = settings.statusLine;
  const mine = typeof line?.command === "string" && line.command.includes("claude-statusline.mjs");
  if (on === mine) return console.log(on ? "もう入っています" : "入っていません");
  if (on && line && typeof line.command !== "string") {
    console.error("今のステータスラインの書き方が分からないので、何も変えていません");
    process.exit(1);
  }
  if (on) {
    const dataHome = resolve(process.env.ICV_HOME ?? join(dirname(SELF), "..", "data"));
    const command = ["node", q(SELF), q(dataHome), ...(line ? [q(line.command)] : [])].join(" ");
    settings.statusLine = { type: "command", ...line, command };
  } else {
    // 前からのコマンドは、3 つ目の引数に入っている
    const before = [...line.command.matchAll(/'((?:[^']|'\\'')*)'/g)][2]?.[1]?.replaceAll(`'\\''`, "'");
    if (before) settings.statusLine = { ...line, command: before };
    else delete settings.statusLine;
  }
  mkdirSync(dirname(file), { recursive: true });
  if (existsSync(file)) copyFileSync(file, `${file}.icv-backup`);
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
  console.log(on ? `入れました（${file} の statusLine。前の中身は settings.json.icv-backup）。外すときは pnpm usage:off` : `外しました（${file}）`);
}
