// API の動きのテスト。偽の claude（test/fixtures/fake-claude.mjs）を使う。
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { call, makeApp, makeFolder, waitFor } from "./helpers.ts";

const FILES = {
  "src/a.ts": "export const a = 1;\nexport function hello() {\n  return a;\n}\n",
  "README.md": "# test\n",
  "docs/spec.pdf": "%PDF-1.4\n%test\n",
  "site/index.html": '<link rel="stylesheet" href="css/a b.css"><p>hi</p>\n',
  "site/css/a b.css": "p { color: red; }\n",
  ".env": "SECRET=1\n",
  "node_modules/x/index.js": "x\n",
};

for (const git of [true, false]) {
  describe(git ? "git のフォルダ" : "普通のフォルダ", () => {
    let env: ReturnType<typeof makeApp>;
    let folder: string;
    let id: string;
    const api = (m: string, p: string, b?: unknown) => call(env.app.handler, m, p, b);

    before(async () => {
      folder = makeFolder(git ? { ...FILES, ".gitignore": "node_modules/\n.env\n" } : FILES, { git });
      env = makeApp();
      const r = await api("POST", "/api/projects", { path: folder });
      assert.equal(r.status, 200);
      assert.equal(r.body.project.isGit, git);
      id = r.body.project.id;
    });
    after(() => {
      env.close();
      rmSync(folder, { recursive: true, force: true });
    });

    test("開いたフォルダが一覧に出る", async () => {
      const r = await api("GET", "/api/projects");
      assert.deepEqual(r.body.projects.map((p: { id: string }) => p.id), [id]);
    });

    test("ファイルの一覧に、秘匿ファイルと node_modules は出ない", async () => {
      const r = await api("GET", `/api/projects/${id}/files`);
      assert.ok(r.body.files.includes("src/a.ts"));
      assert.ok(r.body.files.includes("README.md"));
      assert.ok(!r.body.files.includes(".env"));
      assert.ok(!r.body.files.some((f: string) => f.startsWith("node_modules/")));
    });

    test("ファイルを読める。一覧に無いファイルは読めない", async () => {
      const ok = await api("GET", `/api/projects/${id}/file?path=src/a.ts`);
      assert.equal(ok.body.text, FILES["src/a.ts"]);
      const ng = await api("GET", `/api/projects/${id}/file?path=.env`);
      assert.equal(ng.status, 404);
      const outside = await api("GET", `/api/projects/${id}/file?path=../../etc/passwd`);
      assert.equal(outside.status, 404);
    });

    test("画像と PDF だけを、そのまま返す", async () => {
      const md = await api("GET", `/api/projects/${id}/raw?path=README.md`);
      assert.equal(md.status, 415);
      const pdf = await api("GET", `/api/projects/${id}/raw?path=docs/spec.pdf`);
      assert.equal(pdf.status, 200);
      assert.equal(pdf.body, "%PDF-1.4\n%test\n");
      assert.equal(pdf.headers?.["content-type"], "application/pdf");
      // ブラウザの PDF ビューアで出せるよう sandbox は付けず、ほかのサイトには埋め込ませない
      assert.equal(pdf.headers?.["content-security-policy"], "default-src 'none'; frame-ancestors 'self'");
      assert.equal(pdf.headers?.["accept-ranges"], "bytes");
      // 範囲を決めて読める（pdf.js は大きい PDF を少しずつ読む）
      const part = await call(env.app.handler, "GET", `/api/projects/${id}/raw?path=docs/spec.pdf`, undefined, { range: "bytes=0-3" });
      assert.equal(part.status, 206);
      assert.equal(part.body, "%PDF");
      assert.equal(part.headers?.["content-range"], "bytes 0-3/15");
      const tail = await call(env.app.handler, "GET", `/api/projects/${id}/raw?path=docs/spec.pdf`, undefined, { range: "bytes=-6" });
      assert.equal(tail.body, "%test\n");
      const bad = await call(env.app.handler, "GET", `/api/projects/${id}/raw?path=docs/spec.pdf`, undefined, { range: "bytes=99-" });
      assert.equal(bad.status, 416);
    });

    test("HTML のプレビュー: パスの形で返し、相対パスも読める。sandbox を付け、一覧に無いものは返さない", async () => {
      const html = await api("GET", `/api/projects/${id}/site/site/index.html`);
      assert.equal(html.status, 200);
      assert.equal(html.headers?.["content-type"], "text/html; charset=utf-8");
      // スクリプトは動くが、アプリとは別の相手として動く（アプリの API を呼べない）。外へは通信させない
      const csp = String(html.headers?.["content-security-policy"]);
      assert.match(csp, /^sandbox allow-scripts;/);
      assert.ok(!csp.includes("allow-same-origin"));
      assert.match(csp, /connect-src 'none'/);
      // フォルダを指したら index.html
      assert.equal((await api("GET", `/api/projects/${id}/site/site/`)).body, html.body);
      // 相対パス（空白は %20 のまま来る）
      const css = await api("GET", `/api/projects/${id}/site/site/css/a%20b.css`);
      assert.equal(css.body, "p { color: red; }\n");
      assert.equal(css.headers?.["content-type"], "text/css; charset=utf-8");
      assert.match(String(css.headers?.["content-security-policy"]), /^sandbox/);
      // 秘匿ファイル・node_modules・フォルダの外・無いもの
      for (const p of [".env", "node_modules/x/index.js", "..%2F..%2Fetc%2Fpasswd", "../../etc/passwd", "nope.html"]) {
        assert.equal((await api("GET", `/api/projects/${id}/site/${p}`)).status, 404, p);
      }
    });

    test("全文検索", async () => {
      const r = await api("GET", `/api/projects/${id}/search?q=hello`);
      assert.deepEqual(r.body.hits, [{ path: "src/a.ts", line: 2, text: "export function hello() {" }]);
      const bad = await api("GET", `/api/projects/${id}/search?q=(&re=1`);
      assert.equal(bad.status, 400);
    });

    test("行への質問、返信、解決、削除", async () => {
      const r = await api("POST", `/api/projects/${id}/threads`, { question: "これは何？", path: "src/a.ts", startLine: 2, endLine: 3 });
      assert.equal(r.status, 200);
      const tid = r.body.thread.id;
      assert.equal(r.body.thread.snippet, "export function hello() {\n  return a;");

      const done = await waitFor(async () => {
        const l = await api("GET", `/api/projects/${id}/threads`);
        const t = l.body.threads.find((x: { id: string }) => x.id === tid);
        return t?.status === "done" && t;
      });
      assert.equal(done.messages.at(-1).role, "claude");
      assert.equal(done.sessionId, "fake-session");

      // claude には、読むだけの道具と、安全のための引数を渡している
      const first = JSON.parse(readFileSync(env.log, "utf8").trim().split("\n")[0]!);
      assert.ok(first.args.includes("--restricted"));
      assert.ok(first.args.includes("Read,Grep,Glob"));
      assert.match(first.prompt, /src\/a\.ts` の2〜3行目/);

      const rep = await api("POST", `/api/projects/${id}/threads/${tid}/replies`, { question: "もう少し" });
      assert.equal(rep.status, 200);
      await waitFor(async () => (await api("GET", `/api/projects/${id}/threads`)).body.threads[0].status === "done");
      const second = JSON.parse(readFileSync(env.log, "utf8").trim().split("\n")[1]!);
      assert.ok(second.args.includes("--resume"));
      assert.equal(second.prompt, "もう少し");

      const res = await api("PATCH", `/api/projects/${id}/threads/${tid}`, { resolved: true });
      assert.ok(res.body.thread.resolved);

      const del = await api("DELETE", `/api/projects/${id}/threads/${tid}`);
      assert.equal(del.status, 200);
      assert.equal((await api("GET", `/api/projects/${id}/threads`)).body.threads.length, 0);
    });

    test("PDF への質問: 全体とページ。Claude には Read で PDF を読むよう頼む", async () => {
      const whole = await api("POST", `/api/projects/${id}/threads`, { question: "要点は？", path: "docs/spec.pdf" });
      assert.equal(whole.status, 200);
      assert.equal(whole.body.thread.path, "docs/spec.pdf");
      assert.equal(whole.body.thread.pdfPage, undefined);
      const paged = await api("POST", `/api/projects/${id}/threads`, { question: "この図は？", path: "docs/spec.pdf", pdfPage: 3 });
      assert.equal(paged.body.thread.pdfPage, 3);
      // 選んで聞いたときは、選んだ文も覚える（ページが無ければ覚えない）
      const spot = await api("POST", `/api/projects/${id}/threads`, { question: "「売上」とは？", path: "docs/spec.pdf", pdfPage: 2, pdfText: "売上" });
      assert.equal(spot.body.thread.pdfText, "売上");
      const noPage = await api("POST", `/api/projects/${id}/threads`, { question: "x", path: "docs/spec.pdf", pdfText: "売上" });
      assert.equal(noPage.body.thread.pdfText, undefined);
      const ids = [whole.body.thread.id, paged.body.thread.id];
      await waitFor(async () => (await api("GET", `/api/projects/${id}/threads`)).body.threads.filter((t: { id: string; status: string }) => ids.includes(t.id) && t.status === "done").length === 2);
      const prompts = readFileSync(env.log, "utf8").trim().split("\n").map((l) => JSON.parse(l).prompt as string);
      assert.ok(prompts.some((p) => /PDF `docs\/spec\.pdf` 全体についての質問です/.test(p)));
      assert.ok(prompts.some((p) => /PDF `docs\/spec\.pdf` の 3 ページ目/.test(p) && p.includes('pages に "3"')));
      // 一覧に無い PDF は断る
      assert.equal((await api("POST", `/api/projects/${id}/threads`, { question: "?", path: "docs/none.pdf" })).status, 404);
      for (const t of ids) await api("DELETE", `/api/projects/${id}/threads/${t}`);
    });

    test("読んだ印: 付ける・全部外す", async () => {
      await api("POST", `/api/projects/${id}/reads`, { path: "src/a.ts", read: true });
      assert.ok((await api("GET", `/api/projects/${id}/reads`)).body.reads["src/a.ts"]);
      const del = await api("DELETE", `/api/projects/${id}/reads`);
      assert.deepEqual(del.body.reads, {});
      assert.deepEqual((await api("GET", `/api/projects/${id}/reads`)).body.reads, {});
    });

    test("メモ: 書く・直す・解決・消す。空のメモは断る", async () => {
      const bad = await api("POST", `/api/projects/${id}/notes`, { path: "src/a.ts", startLine: 2, text: "  " });
      assert.equal(bad.status, 400);
      const r = await api("POST", `/api/projects/${id}/notes`, { path: "src/a.ts", startLine: 2, endLine: 3, text: "ここ大事" });
      assert.equal(r.status, 200);
      const nid = r.body.note.id;
      assert.equal(r.body.note.snippet, "export function hello() {\n  return a;");
      const up = await api("PATCH", `/api/projects/${id}/notes/${nid}`, { text: "直した", resolved: true });
      assert.equal(up.body.note.text, "直した");
      assert.ok(up.body.note.resolved);
      assert.equal((await api("GET", `/api/projects/${id}/notes`)).body.notes.length, 1);
      await api("DELETE", `/api/projects/${id}/notes/${nid}`);
      assert.equal((await api("GET", `/api/projects/${id}/notes`)).body.notes.length, 0);
    });

    test("読んだ記録: 付ける・外す。一覧に無いファイルは断る", async () => {
      const r = await api("POST", `/api/projects/${id}/reads`, { path: "src/a.ts", read: true });
      assert.ok(r.body.reads["src/a.ts"]);
      const off = await api("POST", `/api/projects/${id}/reads`, { path: "src/a.ts", read: false });
      assert.deepEqual(off.body.reads, {});
      const ng = await api("POST", `/api/projects/${id}/reads`, { path: ".env", read: true });
      assert.equal(ng.status, 404);
    });

    test("日本語訳: 作る・読む・消す", async () => {
      const base = `/api/projects/${id}/ja?path=src/a.ts`;
      assert.equal((await api("GET", base)).body.ja.status, "none");
      const r = await api("POST", `/api/projects/${id}/ja`, { path: "src/a.ts", grain: "fine" });
      assert.equal(r.status, 200);
      const ja = await waitFor(async () => {
        const j = (await api("GET", base)).body.ja;
        return j.status === "done" && j;
      });
      assert.equal(ja.stale, false);
      assert.equal(ja.blocks[0].ja, "1行目の訳");
      assert.deepEqual((await api("GET", `/api/projects/${id}/ja-list`)).body.states, { "src/a.ts": "done" });
      await api("DELETE", base);
      assert.equal((await api("GET", base)).body.ja.status, "none");
      assert.equal((await api("POST", `/api/projects/${id}/ja`, { path: ".env" })).status, 404);
    });

    test("コードツアー: 無いファイルのステップは除き、行はファイルに収める", async () => {
      assert.equal((await api("POST", `/api/projects/${id}/tours`, { topic: " " })).status, 400);
      const r = await api("POST", `/api/projects/${id}/tours`, { topic: "hello の流れ" });
      const tour = await waitFor(async () => {
        const t = (await api("GET", `/api/projects/${id}/tours`)).body.tours.find((x: { id: string }) => x.id === r.body.tour.id);
        return t.status === "done" && t;
      });
      assert.equal(tour.title, "テストのツアー");
      assert.equal(tour.steps.length, 1);
      assert.equal(tour.steps[0].endLine, 5);
      await api("DELETE", `/api/projects/${id}/tours/${tour.id}`);
      assert.equal((await api("GET", `/api/projects/${id}/tours`)).body.tours.length, 0);
    });

    test("用語集: 集める・足す・消す。同じ用語は断る", async () => {
      await api("POST", `/api/projects/${id}/glossary/generate`, {});
      const g = await waitFor(async () => {
        const s = (await api("GET", `/api/projects/${id}/glossary`)).body;
        return s.job?.status === "done" && s;
      });
      assert.equal(g.job.added, 1);
      assert.equal(g.entries[0].term, "あいさつ");
      assert.equal((await api("POST", `/api/projects/${id}/glossary`, { term: "あいさつ", desc: "x" })).status, 409);
      const m = await api("POST", `/api/projects/${id}/glossary`, { term: "定数", aliases: ["a"], desc: "変わらない値" });
      assert.equal(m.body.entry.source, "manual");
      for (const e of [g.entries[0], m.body.entry]) await api("DELETE", `/api/projects/${id}/glossary/${e.id}`);
      assert.equal((await api("GET", `/api/projects/${id}/glossary`)).body.entries.length, 0);
    });

    test("コードが変わったら、質問の行を付け直す", async () => {
      const r = await api("POST", `/api/projects/${id}/threads`, { question: "q", path: "src/a.ts", startLine: 2, endLine: 3 });
      const note = await api("POST", `/api/projects/${id}/notes`, { path: "src/a.ts", startLine: 2, text: "メモ" });
      await waitFor(async () => (await api("GET", `/api/projects/${id}/threads`)).body.threads[0].status === "done");
      writeFileSync(join(folder, "src/a.ts"), `// 1行足した\n${FILES["src/a.ts"]}`);
      await new Promise((ok) => setTimeout(ok, 2100)); // ファイルの一覧の覚えが切れるまで待つ
      const t = (await api("GET", `/api/projects/${id}/threads`)).body.threads.find((x: { id: string }) => x.id === r.body.thread.id);
      assert.equal(t.startLine, 3);
      assert.equal(t.anchor.state, "moved");
      const n = (await api("GET", `/api/projects/${id}/notes`)).body.notes.find((x: { id: string }) => x.id === note.body.note.id);
      assert.equal(n.startLine, 3);
    });
  });
}

describe("リクエストの確認", () => {
  let env: ReturnType<typeof makeApp>;
  before(() => (env = makeApp()));
  after(() => env.close());

  test("ほかのホスト名からの呼び出しは断る", async () => {
    const r = await call(env.app.handler, "GET", "/api/projects", undefined, { host: "evil.example.com" });
    assert.equal(r.status, 403);
  });
  test("ほかのサイトからの POST は断る", async () => {
    const r = await call(env.app.handler, "POST", "/api/projects", { path: "/" }, { origin: "http://evil.example.com" });
    assert.equal(r.status, 403);
  });
  test("ない道は 404", async () => {
    const r = await call(env.app.handler, "GET", "/api/nothing");
    assert.equal(r.status, 404);
  });
});

describe("画面の配信", () => {
  let env: ReturnType<typeof makeApp>;
  before(() => (env = makeApp()));
  after(() => env.close());

  test("画面の中の道（/p/...）には index.html を返す（ビルド済みのとき）", async (t) => {
    const { hasBuiltWeb } = await import("../../src/server/http/static.ts");
    const { WEB_DIST } = await import("../../src/server/app.ts");
    if (!hasBuiltWeb(WEB_DIST)) return t.skip("npm run build をしていない");
    const { IncomingMessage, ServerResponse } = await import("node:http");
    const { Socket } = await import("node:net");
    const req = new IncomingMessage(new Socket());
    Object.assign(req, { method: "GET", url: "/p/xxx?file=a", headers: { host: "127.0.0.1:4999" } });
    const res = new ServerResponse(req);
    let type = "";
    let body = "";
    res.writeHead = ((_s: number, h: Record<string, string>) => ((type = h["content-type"] ?? ""), res)) as typeof res.writeHead;
    res.end = ((c: Buffer) => ((body = String(c)), res)) as typeof res.end;
    await env.app.handler(req, res);
    assert.match(type, /text\/html/);
    assert.match(body, /<div id="app">/);
  });
});

test("pdf.js の付属ファイル: 決まったフォルダの名前だけ返す", async () => {
  const env = makeApp();
  try {
    const ok = await call(env.app.handler, "GET", "/api/pdfjs/cmaps/78-H.bcmap");
    assert.equal(ok.status, 200);
    assert.equal(ok.headers?.["content-type"], "application/octet-stream");
    for (const bad of ["/api/pdfjs/build/pdf.mjs", "/api/pdfjs/cmaps/..%2Fpackage.json", "/api/pdfjs/cmaps/none.bcmap", "/api/pdfjs/cmaps/LICENSE"]) {
      assert.equal((await call(env.app.handler, "GET", bad)).status, 404, bad);
    }
  } finally {
    env.close();
  }
});
