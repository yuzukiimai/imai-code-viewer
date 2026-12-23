// ターミナル: 開く・出力をつなぐ・入力・閉じる。本物のログインシェルではなく、決まった動きの sh で確かめる
import assert from "node:assert/strict";
import type { ServerResponse } from "node:http";
import { test } from "node:test";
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
  assert.match(b.text(), /^<80>ready[^<]*<100>[^<]*got-hello[\s\S]*\[exit 0\]/);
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
