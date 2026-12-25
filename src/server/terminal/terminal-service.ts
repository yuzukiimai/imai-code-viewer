// ターミナル: 画面の下の欄で、本物のシェル（ふだんのログインシェル）を動かす。
// - 端末は node-pty で開く（vim・less・claude の対話画面なども動く）
// - 画面への出力は SSE、キーの入力・大きさの変更は POST で受ける（WebSocket の部品を足さないため）。
//   SSE はプロジェクトごとに 1 本で、全部のターミナルの出力を id 付きで流す（ターミナルごとに 1 本だと、
//   ブラウザの「同じ相手へのつなぎは 6 本まで」を使い切り、閉じるなどの呼び出しが待たされたままになる）
// - 今の画面（さかのぼれる行も）をサーバーでも持ち（screen.ts）、つなぎ直したとき（再読み込み・出し直し）に、それを送る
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
import { createScreen, type Snapshot } from "./screen.ts";

const require = createRequire(import.meta.url);
const PING_MS = 25_000;

type Session = TerminalInfo & { pty: IPty; cols: number; rows: number; screen: ReturnType<typeof createScreen>; replies: ReturnType<typeof createReplyFilter> };
/** 出力の知らせ。reset: 今の画面（parts。1 つだけ）を送り直すので、先に画面を消す。size: 大きさが変わった（この後の出力は、この大きさのもの）。closed: 閉じた */
type OutMsg = { id: string; d?: string; size?: { cols: number; rows: number }; exit?: number; reset?: boolean; parts?: Snapshot[]; closed?: boolean };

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

/** つないでいる画面。waiting: 今の画面をまだ送っていないターミナルと、その間に来た知らせ（後から順に送る） */
type Client = { res: ServerResponse; waiting: Map<string, OutMsg[]> };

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
  const hubs = new Map<string, Set<Client>>();
  const send = (res: ServerResponse, msg: OutMsg) => res.write(`data: ${JSON.stringify(msg)}\n\n`);
  const broadcast = (project: string, msg: OutMsg) => {
    for (const c of hubs.get(project) ?? []) {
      const q = c.waiting.get(msg.id);
      if (q) q.push(msg);
      else send(c.res, msg);
    }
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
      const s: Session = { id: randomUUID(), project, cwd, title: name, pty: p, cols, rows, screen: createScreen(cols, rows), replies: createReplyFilter() };
      p.onData((d) => {
        s.replies.output(d);
        // 閉じた後に届いた出力は流さない
        if (!sessions.has(s.id)) return;
        s.screen.write(d);
        broadcast(project, { id: s.id, d });
      });
      p.onExit(({ exitCode }) => {
        s.exited = exitCode;
        broadcast(project, { id: s.id, exit: exitCode });
      });
      sessions.set(s.id, s);
      // もうつないでいる画面には、今の画面を送らないので、大きさを知らせる（知らないと、80 桁のまま描いてしまう）
      broadcast(project, { id: s.id, size: { cols, rows } });
      return info(s);
    },
    /** そのプロジェクトの全部のターミナルの出力をつなぐ（SSE。1 本）。今の画面を先に送る */
    attach(project: string, res: ServerResponse) {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      res.write("retry: 1000\n\n");
      const client: Client = { res, waiting: new Map() };
      const set = hubs.get(project) ?? hubs.set(project, new Set()).get(project)!;
      set.add(client);
      for (const s of sessions.values()) {
        if (s.project !== project) continue;
        client.waiting.set(s.id, s.exited === undefined ? [] : [{ id: s.id, exit: s.exited }]);
        s.screen.snapshot((p) => {
          const rest = client.waiting.get(s.id) ?? [];
          client.waiting.delete(s.id);
          if (!set.has(client) || !sessions.has(s.id)) return;
          send(res, { id: s.id, reset: true, parts: [p] });
          for (const m of rest) send(res, m);
        });
      }
      const ping = setInterval(() => res.write(": ping\n\n"), PING_MS);
      res.on("close", () => {
        clearInterval(ping);
        set.delete(client);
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
      // 同じ大きさなら伝えない（シェルが入力の行を描き直してしまうため）
      if (s.cols === c && s.rows === r) return true;
      s.pty.resize(c, r);
      s.screen.resize(c, r);
      s.cols = c;
      s.rows = r;
      // 同じターミナルを出している、ほかの画面もこの大きさで描く（違う幅で描くと崩れる）
      broadcast(s.project, { id, size: { cols: c, rows: r } });
      return true;
    },
    close(id: string) {
      const s = sessions.get(id);
      if (!s) return false;
      if (s.exited === undefined) s.pty.kill();
      sessions.delete(id);
      s.screen.dispose();
      // 今の画面を待っている間に閉じたら、待たずに知らせる
      for (const c of hubs.get(s.project) ?? []) c.waiting.delete(id);
      broadcast(s.project, { id, closed: true });
      return true;
    },
    closeAll() {
      for (const id of [...sessions.keys()]) this.close(id);
      for (const set of hubs.values()) for (const c of set) c.res.end();
    },
  };
}

function clamp(v: unknown, min: number, max: number, def: number) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

export type TerminalService = ReturnType<typeof createTerminalService>;
