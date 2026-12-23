// ターミナル: 画面の下の欄で、本物のシェル（ふだんのログインシェル）を動かす。
// - 端末は node-pty で開く（vim・less・claude の対話画面なども動く）
// - 画面への出力は SSE、キーの入力・大きさの変更は POST で受ける（WebSocket の部品を足さないため）。
//   SSE はプロジェクトごとに 1 本で、全部のターミナルの出力を id 付きで流す（ターミナルごとに 1 本だと、
//   ブラウザの「同じ相手へのつなぎは 6 本まで」を使い切り、閉じるなどの呼び出しが待たされたままになる）
// - 出力は最後の BUF_MAX 字を覚えておき、つなぎ直したとき（再読み込み・起動し直した画面）に、まとめて送り直す
//   出力は、そのときの大きさと組で覚える（zsh は幅いっぱいの空白で「%」を消すので、違う幅で描き直すと「%」が残る）
// - 端末はサーバーが止まるまで残る（画面を閉じても消えない）。「×」か exit で閉じる
// - ほかのサイトからは使えない: 呼び出しの守り（http/security.ts の Host・Origin・JSON の確かめ）と、推測できない端末の id
import { randomUUID } from "node:crypto";
import { accessSync, chmodSync, constants } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { ServerResponse } from "node:http";
import type { IPty } from "node-pty";
import type { TerminalInfo } from "../../shared/types.ts";
import { createReplyFilter } from "./replies.ts";

const require = createRequire(import.meta.url);
/** 覚えておく出力の長さ（字） */
const BUF_MAX = 200_000;
const PING_MS = 25_000;

/** ある大きさのときに出た出力 */
type Part = { cols: number; rows: number; d: string };
type Session = TerminalInfo & { pty: IPty; parts: Part[]; replies: ReturnType<typeof createReplyFilter> };
/** 出力の知らせ。reset: ここまでの出力（parts）を全部送り直すので、先に画面を消す。size: 大きさが変わった（この後の出力は、この大きさのもの）。closed: 閉じた */
type OutMsg = { id: string; d?: string; size?: { cols: number; rows: number }; exit?: number; reset?: boolean; parts?: Part[]; closed?: boolean };

/**
 * pnpm で入れると、node-pty の作り置き（macOS）の spawn-helper に実行の許可が付かず、
 * 「posix_spawnp failed」で開けないことがある。開く前に許可を付けておく
 */
function fixSpawnHelper() {
  try {
    const dir = dirname(require.resolve("node-pty/package.json"));
    const helper = join(dir, "prebuilds", `${process.platform}-${process.arch}`, "spawn-helper");
    try {
      accessSync(helper, constants.X_OK);
    } catch {
      chmodSync(helper, 0o755);
    }
  } catch {
    // 作り置きが無い（組み立てた）ときは何もしない
  }
}

/** 覚えた出力を BUF_MAX までに縮める。古いほうから、記号の途中で切れないよう行の切れ目で捨てる */
function trim(parts: Part[]) {
  let over = parts.reduce((a, p) => a + p.d.length, 0) - BUF_MAX;
  while (over > 0 && parts.length) {
    const p = parts[0]!;
    const nl = p.d.indexOf("\n", over);
    const cut = over >= p.d.length || nl < 0 ? p.d.length : nl + 1;
    over -= cut;
    if (cut >= p.d.length && parts.length > 1) parts.shift();
    else if (cut >= p.d.length) return void (p.d = p.d.slice(-BUF_MAX));
    else p.d = p.d.slice(cut);
  }
}

/** shell・args: 動かすシェル（テストで差し替える）。無ければ $SHELL のログインシェル */
export function createTerminalService(opts: { shell?: string; args?: string[] } = {}) {
  const sessions = new Map<string, Session>();
  let pty: typeof import("node-pty") | null = null;
  const load = () => {
    if (pty) return pty;
    fixSpawnHelper();
    pty = require("node-pty") as typeof import("node-pty");
    return pty;
  };
  /** プロジェクトごとの、つないでいる画面 */
  const hubs = new Map<string, Set<ServerResponse>>();
  const send = (res: ServerResponse, msg: OutMsg) => res.write(`data: ${JSON.stringify(msg)}\n\n`);
  const broadcast = (project: string, msg: OutMsg) => {
    for (const c of hubs.get(project) ?? []) send(c, msg);
  };
  const info = (s: Session): TerminalInfo => ({ id: s.id, project: s.project, cwd: s.cwd, title: s.title, exited: s.exited });

  return {
    list: (project: string): TerminalInfo[] => [...sessions.values()].filter((s) => s.project === project).map(info),
    /** 端末を開く（そのプロジェクトのフォルダで、ふだんのログインシェル） */
    open(project: string, cwd: string, size: { cols: number; rows: number }): TerminalInfo {
      const shell = opts.shell ?? (process.env.SHELL || (process.platform === "win32" ? "powershell.exe" : "/bin/zsh"));
      const cols = clamp(size.cols, 20, 500, 80);
      const rows = clamp(size.rows, 5, 200, 24);
      const p = load().spawn(shell, opts.args ?? (process.platform === "win32" ? [] : ["-l"]), {
        name: "xterm-256color",
        cols,
        rows,
        cwd,
        env: { ...process.env, TERM: "xterm-256color", COLORTERM: "truecolor" } as Record<string, string>,
      });
      // 名前はシェルの名前（zsh など。番号は付けない）
      const name = shell.split(/[\\/]/).at(-1)!.replace(/\.exe$/i, "");
      const s: Session = { id: randomUUID(), project, cwd, title: name, pty: p, parts: [{ cols, rows, d: "" }], replies: createReplyFilter() };
      p.onData((d) => {
        s.replies.output(d);
        s.parts.at(-1)!.d += d;
        trim(s.parts);
        // 閉じた後に届いた出力は流さない
        if (sessions.has(s.id)) broadcast(project, { id: s.id, d });
      });
      p.onExit(({ exitCode }) => {
        s.exited = exitCode;
        broadcast(project, { id: s.id, exit: exitCode });
      });
      sessions.set(s.id, s);
      return info(s);
    },
    /** そのプロジェクトの全部のターミナルの出力をつなぐ（SSE。1 本）。覚えている出力を先に送る */
    attach(project: string, res: ServerResponse) {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      res.write("retry: 1000\n\n");
      for (const s of sessions.values()) {
        if (s.project !== project) continue;
        send(res, { id: s.id, reset: true, parts: s.parts });
        if (s.exited !== undefined) send(res, { id: s.id, exit: s.exited });
      }
      const set = hubs.get(project) ?? hubs.set(project, new Set()).get(project)!;
      set.add(res);
      const ping = setInterval(() => res.write(": ping\n\n"), PING_MS);
      res.on("close", () => {
        clearInterval(ping);
        set.delete(res);
      });
    },
    input(id: string, data: string) {
      const s = sessions.get(id);
      if (!s || s.exited !== undefined) return false;
      // 余分な「端末の返事」は、シェルに文字として入るので捨てる（replies.ts）
      let d = s.replies.input(data);
      // Shift+Enter（ESC と Enter）は、zsh が vi 風のキー設定だと改行にならず実行される。zsh が入力を待っているときは、
      // どの設定でも改行が入るよう、改行の貼り付けとして渡す
      if (d.includes("\x1b\r") && /(^|[/-])zsh$/.test(s.pty.process)) d = d.replaceAll("\x1b\r", "\x1b[200~\n\x1b[201~");
      if (d) s.pty.write(d);
      return true;
    },
    resize(id: string, cols: number, rows: number) {
      const s = sessions.get(id);
      if (!s || s.exited !== undefined) return false;
      const c = clamp(cols, 20, 500, 80);
      const r = clamp(rows, 5, 200, 24);
      const last = s.parts.at(-1)!;
      // 同じ大きさなら伝えない（シェルが入力の行を描き直してしまうため）
      if (last.cols === c && last.rows === r) return true;
      s.pty.resize(c, r);
      if (last.d) s.parts.push({ cols: c, rows: r, d: "" });
      else (last.cols = c), (last.rows = r);
      // 同じターミナルを出している、ほかの画面もこの大きさで描く（違う幅で描くと崩れる）
      broadcast(s.project, { id, size: { cols: c, rows: r } });
      return true;
    },
    close(id: string) {
      const s = sessions.get(id);
      if (!s) return false;
      if (s.exited === undefined) s.pty.kill();
      sessions.delete(id);
      broadcast(s.project, { id, closed: true });
      return true;
    },
    closeAll() {
      for (const id of [...sessions.keys()]) this.close(id);
      for (const set of hubs.values()) for (const c of set) c.end();
    },
  };
}

function clamp(v: unknown, min: number, max: number, def: number) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

export type TerminalService = ReturnType<typeof createTerminalService>;
