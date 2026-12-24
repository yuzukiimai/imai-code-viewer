// ターミナル: 開く・出力をつなぐ・入力・閉じる。本物のログインシェルではなく、決まった動きの sh で確かめる
import assert from "node:assert/strict";
import type { ServerResponse } from "node:http";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { createScreen } from "../../src/server/terminal/screen.ts";
import { createTerminalService } from "../../src/server/terminal/terminal-service.ts";

/** SSE の書き込みを集める、にせの応答 */
function fakeRes() {
  const out: string[] = [];
  const onClose: (() => void)[] = [];
  const res = {
    writeHead() {},
    write(s: string) {
      out.push(s);
      return true;
    },
    on(ev: string, f: () => void) {
      if (ev === "close") onClose.push(f);
    },
    end() {
      for (const f of onClose) f();
    },
  } as unknown as ServerResponse;
  const text = () =>
    out
      .filter((s) => s.startsWith("data: "))
      .map((s) => JSON.parse(s.slice(6)) as { id: string; d?: string; parts?: { cols: number; rows: number; d: string }[]; exit?: number; closed?: boolean; size?: { cols: number; rows: number } })
      .map((m) => (m.closed ? `[closed ${m.id.slice(0, 4)}]` : m.size ? `[size ${m.size.cols}x${m.size.rows}]` : (m.parts?.map((p) => `<${p.cols}>${p.d}`).join("") ?? m.d ?? `[exit ${m.exit}]`)))
      .join("");
  return { res, text };
}

const waitFor = async (f: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) throw new Error("時間切れ");
    await new Promise((r) => setTimeout(r, 20));
  }
};

test("ターミナル: 開いて、入力を渡し、出力を受け、終わりを知らせる。出力はプロジェクトごとに 1 本で流し、つなぎ直すと覚えた出力を送り直す", async () => {
  const terms = createTerminalService({ shell: "/bin/sh", args: ["-c", "echo ready; read x; echo got-$x"] });
  const t = terms.open("p1", process.cwd(), { cols: 80, rows: 24 });
  assert.deepEqual(terms.list("p1").map((x) => x.id), [t.id]);
  assert.deepEqual(terms.list("p2"), []);
  const a = fakeRes();
  terms.attach("p1", a.res);
  // ほかのプロジェクトの出力は流れない
  const other = fakeRes();
  terms.attach("p2", other.res);
  await waitFor(() => a.text().includes("ready"));
  terms.resize(t.id, 80, 24); // 同じ大きさなら何もしない
  terms.resize(t.id, 100, 30);
  // 変わったときだけ、つないでいる画面に知らせる
  assert.deepEqual(a.text().match(/\[size [^\]]*\]/g), ["[size 100x30]"]);
  assert.equal(other.text(), "");
  assert.ok(terms.input(t.id, "hello\r"));
  await waitFor(() => a.text().includes("got-hello") && a.text().includes("[exit 0]"));
  // 終わったら入力は断る
  assert.equal(terms.input(t.id, "x"), false);
  // あとからつないでも、覚えた出力と終わりが届く
  const b = fakeRes();
  terms.attach("p1", b.res);
  await waitFor(() => b.text().includes("[exit 0]"));
  assert.match(b.text(), /^<100>ready[^<]*got-hello[\s\S]*\[exit 0\]$/);
  // 2 つ目も同じ 1 本に流れる。閉じると知らせる
  const t2 = terms.open("p1", process.cwd(), { cols: 80, rows: 24 });
  terms.input(t2.id, "two\r");
  await waitFor(() => a.text().includes("got-two"));
  assert.ok(terms.close(t2.id));
  assert.ok(a.text().includes(`[closed ${t2.id.slice(0, 4)}]`));
  assert.ok(terms.close(t.id));
  assert.deepEqual(terms.list("p1"), []);
  assert.equal(other.text(), "");
  terms.closeAll();
});

test("Shift+Enter（ESC と Enter）は、zsh のキー設定が emacs 風でも vi 風でも、実行せずに改行する。ほかのプログラムにはそのまま渡す", { skip: !existsSync("/bin/zsh") }, async () => {
  // -f: 利用者の設定を読まない
  const terms = createTerminalService({ shell: "/bin/zsh", args: ["-f"] });
  try {
    const t = terms.open("p1", process.cwd(), { cols: 80, rows: 24 });
    const a = fakeRes();
    terms.attach("p1", a.res);
    await waitFor(() => a.text().includes("% "));
    for (const mode of ["-e", "-v"]) {
      terms.input(t.id, `bindkey ${mode}; echo set$((1+1))${mode}\r`);
      await waitFor(() => a.text().includes(`set2${mode}`));
      await new Promise((r) => setTimeout(r, 100));
      const from = a.text().length;
      terms.input(t.id, "echo A$((1+1))");
      terms.input(t.id, "\x1b\r");
      terms.input(t.id, "echo B$((1+1))");
      await waitFor(() => a.text().slice(from).includes("B$((1+1))"));
      assert.ok(!a.text().slice(from).includes("A2"), `${mode}: まだ実行しない`);
      terms.input(t.id, "\r");
      await waitFor(() => /A2\s+B2/.test(a.text().slice(from)));
    }
    terms.input(t.id, "stty raw -echo; echo go$((1+1)); head -c 2 | od -An -tx1; stty sane\r");
    await waitFor(() => a.text().includes("go2"));
    await new Promise((r) => setTimeout(r, 100));
    terms.input(t.id, "\x1b\r");
    await waitFor(() => /1b\s+0d/.test(a.text()));
  } finally {
    terms.closeAll();
  }
});

test("今の画面を送り直す: 長い出力のあとも、初めに一度だけ描いたもの・全画面・カーソル・マウスの設定が残る", async () => {
  const { Terminal } = createRequire(import.meta.url)("@xterm/xterm") as typeof import("@xterm/xterm");
  const src = createScreen(40, 10);
  src.write("before\r\n\x1b[?1049h\x1b[?25l\x1b[?1003;1006h\x1b[?2004h\x1b[2J\x1b[8;1H\x1b[31m╭─日本語─╮\x1b[0m");
  for (let i = 0; i < 30_000; i++) src.write(`\x1b[1;1H* working ${i}\x1b[K`);
  src.resize(50, 12);
  const s = await new Promise<{ cols: number; rows: number; d: string }>((r) => src.snapshot(r));
  assert.deepEqual([s.cols, s.rows], [50, 12]);
  assert.ok(s.d.endsWith("\x1b[?25l\x1b[?1006h"));
  const term = new Terminal({ cols: s.cols, rows: s.rows, allowProposedApi: true });
  await new Promise<void>((r) => term.write(s.d, r));
  const line = (i: number) => term.buffer.active.getLine(i)?.translateToString(true);
  assert.equal(term.buffer.active.type, "alternate");
  assert.equal(line(0), "* working 29999");
  assert.equal(line(7), "╭─日本語─╮");
  assert.equal(term.modes.bracketedPasteMode, true);
  assert.equal(term.modes.mouseTrackingMode, "any");
  assert.equal(term.buffer.normal.getLine(0)?.translateToString(true), "before");
  term.dispose();
  src.dispose();
});

test("ターミナル: つないだあとに開いたものは、大きさを知らせる", () => {
  const terms = createTerminalService({ shell: "/bin/sh", args: ["-c", "sleep 5"] });
  const a = fakeRes();
  terms.attach("p1", a.res);
  terms.open("p1", process.cwd(), { cols: 120, rows: 30 });
  assert.match(a.text(), /\[size 120x30\]/);
  terms.closeAll();
});
