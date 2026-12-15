// ターミナル: 画面の下の欄で、本物のシェル（ふだんのログインシェル）を動かす。
// - 端末は node-pty で開く（vim・less・claude の対話画面なども動く）
// - 画面への出力は SSE、キーの入力・大きさの変更は POST で受ける（WebSocket の部品を足さないため）
// - 出力は最後の BUF_MAX 字を覚えておき、つなぎ直したとき（再読み込み・起動し直した画面）に、まとめて送り直す
// - 端末はサーバーが止まるまで残る（画面を閉じても消えない）。「×」か exit で閉じる
// - ほかのサイトからは使えない: 呼び出しの守り（http/security.ts の Host・Origin・JSON の確かめ）と、推測できない端末の id
import { randomUUID } from "node:crypto";
import { accessSync, chmodSync, constants } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { ServerResponse } from "node:http";
import type { IPty } from "node-pty";
import type { TerminalInfo } from "../../shared/types.ts";

const require = createRequire(import.meta.url);
/** 覚えておく出力の長さ（字） */
const BUF_MAX = 200_000;
const PING_MS = 25_000;

type Session = TerminalInfo & { pty: IPty; buf: string; clients: Set<ServerResponse> };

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
  const send = (res: ServerResponse, msg: { d?: string; exit?: number }) => res.write(`data: ${JSON.stringify(msg)}\n\n`);
  const info = (s: Session): TerminalInfo => ({ id: s.id, project: s.project, cwd: s.cwd, title: s.title, exited: s.exited });

  return {
    list: (project: string): TerminalInfo[] => [...sessions.values()].filter((s) => s.project === project).map(info),
    /** 端末を開く（そのプロジェクトのフォルダで、ふだんのログインシェル） */
    open(project: string, cwd: string, size: { cols: number; rows: number }): TerminalInfo {
      const shell = opts.shell ?? (process.env.SHELL || (process.platform === "win32" ? "powershell.exe" : "/bin/zsh"));
      const p = load().spawn(shell, opts.args ?? (process.platform === "win32" ? [] : ["-l"]), {
        name: "xterm-256color",
        cols: clamp(size.cols, 20, 500, 80),
        rows: clamp(size.rows, 5, 200, 24),
        cwd,
        env: { ...process.env, TERM: "xterm-256color", COLORTERM: "truecolor" } as Record<string, string>,
      });
      // 名前はシェルの名前（zsh・zsh 2 …）
      const name = shell.split(/[\\/]/).at(-1)!.replace(/\.exe$/i, "");
      const n = [...sessions.values()].filter((s) => s.project === project).length + 1;
      const s: Session = { id: randomUUID(), project, cwd, title: n > 1 ? `${name} ${n}` : name, pty: p, buf: "", clients: new Set() };
      p.onData((d) => {
        s.buf = (s.buf + d).slice(-BUF_MAX);
        for (const c of s.clients) send(c, { d });
      });
      p.onExit(({ exitCode }) => {
        s.exited = exitCode;
        for (const c of s.clients) send(c, { exit: exitCode });
      });
      sessions.set(s.id, s);
      return info(s);
    },
    /** 出力をつなぐ（SSE）。覚えている出力を先に送る */
    attach(id: string, res: ServerResponse) {
      const s = sessions.get(id);
      if (!s) return false;
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      res.write("retry: 1000\n\n");
      if (s.buf) send(res, { d: s.buf });
      if (s.exited !== undefined) send(res, { exit: s.exited });
      s.clients.add(res);
      const ping = setInterval(() => res.write(": ping\n\n"), PING_MS);
      res.on("close", () => {
        clearInterval(ping);
        s.clients.delete(res);
      });
      return true;
    },
    input(id: string, data: string) {
      const s = sessions.get(id);
      if (!s || s.exited !== undefined) return false;
      s.pty.write(data);
      return true;
    },
    resize(id: string, cols: number, rows: number) {
      const s = sessions.get(id);
      if (!s || s.exited !== undefined) return false;
      s.pty.resize(clamp(cols, 20, 500, 80), clamp(rows, 5, 200, 24));
      return true;
    },
    close(id: string) {
      const s = sessions.get(id);
      if (!s) return false;
      if (s.exited === undefined) s.pty.kill();
      for (const c of s.clients) c.end();
      sessions.delete(id);
      return true;
    },
    closeAll() {
      for (const id of [...sessions.keys()]) this.close(id);
    },
  };
}

function clamp(v: unknown, min: number, max: number, def: number) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

export type TerminalService = ReturnType<typeof createTerminalService>;
