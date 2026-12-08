// 1 つの言語サーバー（のプロセス）を受け持つ。
// - 初めて使うときに起動し、しばらく使わなければ止める（メモリを空けるため）
// - 開いたファイルの中身は、問い合わせの前にサーバーへ送る（didOpen・didChange）。ほかのファイルはサーバーが自分で読む
// - 続けて落ちるときは、しばらく起動し直さない
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { createRpc, type Rpc } from "./rpc.ts";
import { extOf, type ServerSpec } from "./servers.ts";

const IDLE_MS = 15 * 60 * 1000;
const REQUEST_MS = 60 * 1000;
const MAX_FAILS = 3;
const FAIL_WINDOW_MS = 60 * 1000;

export function createLspClient(spec: ServerSpec, root: string) {
  let child: ChildProcessWithoutNullStreams | null = null;
  let rpc: Rpc | null = null;
  let ready: Promise<Rpc> | null = null;
  let idle: NodeJS.Timeout | undefined;
  let stderr = "";
  const fails: number[] = [];
  /** サーバーに送ったファイルの中身（絶対パス → 版と中身） */
  const docs = new Map<string, { version: number; text: string }>();

  function stop() {
    clearTimeout(idle);
    child?.kill();
    child = null;
    rpc = null;
    ready = null;
    docs.clear();
  }

  function start(): Promise<Rpc> {
    const recent = fails.filter((t) => Date.now() - t < FAIL_WINDOW_MS);
    if (recent.length >= MAX_FAILS) {
      return Promise.reject(new Error(`${spec.name} の言語サーバーが続けて止まったため、少し待ってから使います。${stderr.slice(-300)}`));
    }
    stderr = "";
    const c = spawn(spec.command, spec.args, { cwd: root, stdio: ["pipe", "pipe", "pipe"] });
    child = c;
    const r = createRpc(c);
    c.stderr.on("data", (d) => (stderr = (stderr + d).slice(-2000)));
    c.on("exit", () => {
      if (child === c) {
        fails.push(Date.now());
        child = null;
        rpc = null;
        ready = null;
        docs.clear();
      }
    });
    const started = new Promise<void>((ok, ng) => {
      c.once("spawn", ok);
      c.once("error", (e) => ng(new Error(`${spec.name} の言語サーバーを起動できませんでした（${spec.command}）: ${e.message}`)));
    });
    const uri = pathToFileURL(root).href;
    return started
      .then(() =>
        r.request(
          "initialize",
          {
            processId: process.pid,
            clientInfo: { name: "imai-code-viewer" },
            rootUri: uri,
            rootPath: root,
            workspaceFolders: [{ uri, name: basename(root) }],
            capabilities: {
              general: { positionEncodings: ["utf-16"] },
              textDocument: {
                synchronization: { didSave: false },
                definition: { linkSupport: true },
                implementation: { linkSupport: true },
                references: {},
                hover: { contentFormat: ["markdown", "plaintext"] },
                callHierarchy: {},
              },
              workspace: { workspaceFolders: true, configuration: true, symbol: {}, didChangeWatchedFiles: { dynamicRegistration: false } },
              window: { workDoneProgress: false },
            },
          },
          REQUEST_MS,
        ),
      )
      .then(() => {
        r.notify("initialized", {});
        rpc = r;
        return r;
      })
      .catch((e: Error) => {
        stop();
        throw e;
      });
  }

  function touch() {
    clearTimeout(idle);
    idle = setTimeout(stop, IDLE_MS);
    idle.unref?.();
  }

  async function ensure(): Promise<Rpc> {
    touch();
    if (rpc) return rpc;
    ready ??= start();
    return ready;
  }

  return {
    spec,
    /** ファイルの今の中身をサーバーへ送る */
    async sync(abs: string, text: string) {
      const r = await ensure();
      const uri = pathToFileURL(abs).href;
      const d = docs.get(abs);
      if (!d) {
        docs.set(abs, { version: 1, text });
        r.notify("textDocument/didOpen", { textDocument: { uri, languageId: spec.languageIds[extOf(abs)] ?? "plaintext", version: 1, text } });
      } else if (d.text !== text) {
        d.version++;
        d.text = text;
        r.notify("textDocument/didChange", { textDocument: { uri, version: d.version }, contentChanges: [{ text }] });
      }
    },
    async request<T>(method: string, params: unknown): Promise<T> {
      const r = await ensure();
      return r.request<T>(method, params, REQUEST_MS);
    },
    /** ディスクの上でファイルが変わったと知らせる（起動していなければ何もしない） */
    changed(changes: { abs: string; exists: boolean }[]) {
      if (!rpc || !changes.length) return;
      rpc.notify("workspace/didChangeWatchedFiles", {
        changes: changes.map((c) => ({ uri: pathToFileURL(c.abs).href, type: c.exists ? 2 : 3 })),
      });
    },
    openCount: () => docs.size,
    running: () => !!rpc,
    stop,
  };
}

export type LspClient = ReturnType<typeof createLspClient>;
