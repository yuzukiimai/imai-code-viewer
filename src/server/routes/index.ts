// API の道の一覧。機能ごとに分けたいときは、この中の register〇〇 を別のファイルに出す。
import type { NewNoteBody, NewThreadBody, ReplyBody, SearchQuery } from "../../shared/types.ts";
import { MODELS, modelOf } from "../config.ts";
import { HttpError, readJsonBody } from "../http/respond.ts";
import { primerFor } from "../learn/primer.ts";
import { usageStore } from "../claude/usage.ts";
import { isConvertKind, isRuleKind, readRules, saveRules } from "../learn/convert-rules.ts";
import type { Router } from "../http/router.ts";
import { browse } from "../projects/browse.ts";
import type { Workspace } from "../projects/workspace.ts";
import type { Registry } from "../projects/registry.ts";
import { searchText } from "../search/text-search.ts";
import { relatedDocs } from "../files/related-docs.ts";
import { blameLine } from "../git/blame.ts";
import { createReadStream } from "node:fs";

const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
};
/**
 * 範囲の指定（Range: bytes=start-end）を読む。無い・読めないときは null（全体を送る）。
 * 合わない範囲（ファイルの外）は "bad"
 */
function parseRange(h: string | undefined, size: number): { start: number; end: number } | null | "bad" {
  const m = h?.match(/^bytes=(\d*)-(\d*)$/);
  if (!m || (!m[1] && !m[2])) return null;
  let start: number;
  let end: number;
  if (!m[1]) {
    // bytes=-500: 最後の 500 バイト
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  }
  return start > end || start >= size ? "bad" : { start, end };
}

export function registerRoutes(r: Router, ws: Workspace, registry: Registry, rulesDir: string, dataHome: string) {
  // ---- プロジェクト（見るフォルダ） ----
  r.get("/api/projects", () => ({ projects: registry.list() }));
  r.post("/api/projects", async ({ req }) => {
    const body = await readJsonBody<{ path?: string }>(req);
    if (!body.path) throw new HttpError(400, "フォルダを選んでください");
    return { project: ws.openFolder(String(body.path)) };
  });
  r.delete("/api/projects/:id", ({ params }) => {
    ws.forget(params.id!);
    return { ok: true };
  });
  r.get("/api/browse", ({ query }) => browse(query.get("path")));
  r.get("/api/models", () => ({ models: MODELS }));

  // ---- ファイル ----
  r.get("/api/projects/:id", ({ params }) => ({ project: ws.get(params.id!).info }));
  r.get("/api/projects/:id/files", ({ params }) => ({ files: ws.get(params.id!).files.list() }));
  // .gitignore で外したファイル（ツリーの「外したファイルも」）
  r.get("/api/projects/:id/ignored-files", ({ params }) => ws.get(params.id!).files.listIgnored());
  r.get("/api/projects/:id/file", ({ params, query }) => {
    const path = query.get("path") ?? "";
    const res = ws.get(params.id!).files.read(path);
    if ("error" in res) throw new HttpError(res.status, res.error);
    return { path, text: res.text };
  });
  // ファイルの帯の「このファイルは何か」（import のつながり・中にあるもの・テスト）
  r.get("/api/projects/:id/file-summary", ({ params, query }) => {
    const p = ws.get(params.id!);
    const path = query.get("path") ?? "";
    const res = p.files.read(path);
    if ("error" in res) throw new HttpError(res.status, res.error);
    return { summary: p.code.summary(path, res.text) };
  });
  // 「たどる」: そのファイルから進める先
  r.get("/api/projects/:id/walk", ({ params, query }) => {
    const p = ws.get(params.id!);
    const path = query.get("path") ?? "";
    if (!p.files.has(path)) throw new HttpError(404, "ファイルがありません");
    return p.code.walk(path);
  });
  // 機能の一覧（profile の features。ツリーを機能で絞る・読む順・変更が効くところ）
  r.get("/api/projects/:id/features", ({ params }) => ({ features: ws.get(params.id!).code.features() }));
  // 「たどる」で選べる、API・裏の処理の側の機能（ツリーの「機能で絞る」には出さない）
  r.get("/api/projects/:id/api-features", ({ params }) => ({ features: ws.get(params.id!).code.apiFeatures() }));
  // 読み手: URL の一覧・テーブル・画面と、画面が呼ぶ URL（profile の readers。無ければ探す）
  r.get("/api/projects/:id/readers", ({ params }) => ws.get(params.id!).code.readers());
  // 地図のもと（機能に入っているファイルどうしのつながり・テーブルを使うファイル・起動の入口のコマンド）
  r.get("/api/projects/:id/map-data", ({ params }) => ws.get(params.id!).code.mapData());
  // データの流れ（同じ名前で結ばれた送る側と受け取る側。profile の signals）
  r.get("/api/projects/:id/signals", ({ params }) => ({ signals: ws.get(params.id!).code.signals() }));
  // 入口の一覧と、入口からこのファイルまでの道・層のつながり
  r.get("/api/projects/:id/entries", ({ params }) => ({ entries: ws.get(params.id!).code.entries() }));
  r.get("/api/projects/:id/entry-paths", ({ params, query }) => {
    const p = ws.get(params.id!);
    const path = query.get("path") ?? "";
    if (!p.files.has(path)) throw new HttpError(404, "そのファイルはありません");
    return p.code.entryPaths(path);
  });
  // 置き場所（層）・ファイルの名前の説明・パスを短く見せる決まり（profile.json）。本体のよくあるものは画面で足す
  r.get("/api/projects/:id/layout", ({ params }) => {
    const pr = ws.get(params.id!).profile();
    return { layout: { layers: pr.layers ?? [], fileRules: pr.fileRules ?? [], packages: pr.packages ?? [] } };
  });
  // 設計のページの、profile に書いたもの（章・フォルダの役割の文書）
  // 反映した直し（map-fix.json）を当てたもの。fixed は直しを当てた文の id
  r.get("/api/projects/:id/map-guide", ({ params }) => ws.get(params.id!).mapFix.guide());
  // 処理の流れ（start: "GET /users" か "SCREEN /users"）
  r.get("/api/projects/:id/flow", ({ params, query }) => ws.get(params.id!).flow.trace(query.get("start") ?? ""));
  // 説明が、比べる元のコードと合っているか
  r.get("/api/projects/:id/map-check", ({ params }) => ws.get(params.id!).mapFix.check());
  // 説明の直し案（Claude）
  r.get("/api/projects/:id/map-fix", ({ params }) => ws.get(params.id!).mapFix.state());
  r.post("/api/projects/:id/map-fix", async ({ params, req }) => {
    const body = await readJsonBody<{ model?: string }>(req);
    await ws.get(params.id!).mapFix.start(modelOf(body.model));
    return ws.get(params.id!).mapFix.state();
  });
  r.post("/api/projects/:id/map-fix/:act", async ({ params, req }) => {
    const body = await readJsonBody<{ id?: string }>(req);
    const m = ws.get(params.id!).mapFix;
    const id = String(body.id ?? "");
    if (params.act === "apply") m.apply(id);
    else if (params.act === "dismiss") m.dismiss(id);
    else if (params.act === "revert") m.revert(id);
    else throw new HttpError(404, "そのやり方はありません");
    return m.state();
  });
  // profile.json の下書き（Claude）。選んだ項目を profile.json に入れる
  r.get("/api/projects/:id/profile-draft", ({ params }) => ws.get(params.id!).profileDraft.state());
  r.post("/api/projects/:id/profile-draft", async ({ params, req }) => {
    const body = await readJsonBody<{ model?: string }>(req);
    const d = ws.get(params.id!).profileDraft;
    d.start(modelOf(body.model));
    return d.state();
  });
  r.post("/api/projects/:id/profile-draft/apply", async ({ params, req }) => {
    const body = await readJsonBody<{ keys?: unknown }>(req);
    const d = ws.get(params.id!).profileDraft;
    d.apply(Array.isArray(body.keys) ? body.keys.map(String) : []);
    return d.state();
  });
  r.post("/api/projects/:id/profile-draft/dismiss", ({ params }) => {
    const d = ws.get(params.id!).profileDraft;
    d.dismiss();
    return d.state();
  });
  // 関係する文書（このファイルのパス・フォルダ・名前が書いてある .md）
  r.get("/api/projects/:id/related", ({ params, query }) => {
    const path = query.get("path") ?? "";
    const files = ws.get(params.id!).files;
    if (!files.has(path)) throw new HttpError(404, "そのファイルはありません");
    return relatedDocs(path, files, ws.get(params.id!).profile().docs?.rules ?? []);
  });
  // 行の変更履歴（git blame）
  r.get("/api/projects/:id/blame", async ({ params, query }) => {
    const p = ws.get(params.id!);
    const path = query.get("path") ?? "";
    if (!p.info.isGit) throw new HttpError(400, "Git のフォルダではないので、変更履歴はありません");
    if (!p.files.has(path)) throw new HttpError(404, "ファイルがありません");
    return blameLine(p.info.root, path, Math.max(1, Number(query.get("line")) || 1));
  });
  // 画像と PDF だけを、そのまま返す（画像を開いたとき・Markdown のプレビューの画像・PDF を開いたとき）
  r.get("/api/projects/:id/raw", ({ params, query, req, res }) => {
    const path = query.get("path") ?? "";
    const ext = path.split(".").at(-1)?.toLowerCase() ?? "";
    const pdf = ext === "pdf";
    const type = pdf ? "application/pdf" : IMAGE_TYPES[ext];
    if (!type) throw new HttpError(415, "画像と PDF のファイルだけを返します");
    if (pdf) {
      // PDF は大きさの上限なし。全部を一度に読まず、少しずつ送る。範囲の指定にも答える
      // （pdf.js は、要るページの分だけを範囲で読みに来る。大きい PDF でも、開くのが速く、メモリーも食わない）
      const at = ws.get(params.id!).files.locate(path);
      if ("error" in at) throw new HttpError(at.status, at.error);
      const range = parseRange(req.headers.range, at.size);
      const name = encodeURIComponent(path.split("/").at(-1) ?? "file.pdf");
      const common = {
        "content-type": type,
        "accept-ranges": "bytes",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        // ブラウザの PDF ビューアでも出せるよう sandbox は付けず、ほかのサイトには埋め込ませない
        "content-security-policy": "default-src 'none'; frame-ancestors 'self'",
        "content-disposition": `inline; filename*=UTF-8''${name}`,
      };
      if (range === "bad") {
        res.writeHead(416, { ...common, "content-range": `bytes */${at.size}` });
        res.end();
        return undefined;
      }
      const { start, end } = range ?? { start: 0, end: at.size - 1 };
      res.writeHead(range ? 206 : 200, {
        ...common,
        "content-length": String(Math.max(0, end - start + 1)),
        ...(range ? { "content-range": `bytes ${start}-${end}/${at.size}` } : {}),
      });
      if (at.size === 0) {
        res.end();
        return undefined;
      }
      const stream = createReadStream(at.abs, { start, end });
      stream.on("error", () => res.destroy());
      res.on("close", () => stream.destroy());
      stream.pipe(res);
      return undefined;
    }
    const r = ws.get(params.id!).files.readBytes(path);
    if ("error" in r) throw new HttpError(r.status, r.error);
    res.writeHead(200, {
      "content-type": type,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      // SVG の中のスクリプトを、このサイトの権限で動かさない（直接開かれたときのため）
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    });
    res.end(r.bytes);
    return undefined;
  });
  r.get("/api/projects/:id/search", ({ params, query }) => {
    const q: SearchQuery = {
      q: query.get("q") ?? "",
      caseSensitive: query.get("cs") === "1",
      wholeWord: query.get("ww") === "1",
      regex: query.get("re") === "1",
      include: query.get("include") ?? "",
      exclude: query.get("exclude") ?? "",
    };
    return searchText(ws.get(params.id!).files, q);
  });

  // ---- 知らせ（SSE） ----
  r.get("/api/projects/:id/events", ({ params, res }) => {
    const p = ws.get(params.id!);
    p.events.attach(res, p.threads.liveSnapshot().map((l) => ({ type: "live" as const, ...l })));
    return undefined;
  });

  // ---- 質問のスレッド ----
  r.get("/api/projects/:id/threads", ({ params }) => ({ threads: ws.get(params.id!).threads.list() }));
  r.post("/api/projects/:id/threads", async ({ params, req }) => {
    const body = await readJsonBody<NewThreadBody>(req);
    return { thread: ws.get(params.id!).threads.create(body) };
  });
  r.delete("/api/projects/:id/threads", ({ params }) => {
    ws.get(params.id!).threads.removeAll();
    return { ok: true };
  });
  r.post("/api/projects/:id/threads/:tid/replies", async ({ params, req }) => {
    const body = await readJsonBody<ReplyBody>(req);
    return { thread: ws.get(params.id!).threads.reply(params.tid!, body) };
  });
  r.patch("/api/projects/:id/threads/:tid", async ({ params, req }) => {
    const body = await readJsonBody<{ resolved?: boolean }>(req);
    return { thread: ws.get(params.id!).threads.setResolved(params.tid!, !!body.resolved) };
  });
  r.delete("/api/projects/:id/threads/:tid", ({ params }) => {
    ws.get(params.id!).threads.remove(params.tid!);
    return { ok: true };
  });
  r.delete("/api/projects/:id/threads/:tid/messages/:index", ({ params }) => ({
    thread: ws.get(params.id!).threads.removeMessage(params.tid!, Number(params.index)),
  }));

  // ---- メモ ----
  r.get("/api/projects/:id/notes", ({ params }) => ({ notes: ws.get(params.id!).notes.list() }));
  r.post("/api/projects/:id/notes", async ({ params, req }) => {
    const body = await readJsonBody<NewNoteBody>(req);
    return { note: ws.get(params.id!).notes.create(body) };
  });
  r.patch("/api/projects/:id/notes/:nid", async ({ params, req }) => {
    const body = await readJsonBody<{ text?: unknown; resolved?: unknown }>(req);
    return { note: ws.get(params.id!).notes.update(params.nid!, body) };
  });
  r.delete("/api/projects/:id/notes/:nid", ({ params }) => {
    ws.get(params.id!).notes.remove(params.nid!);
    return { ok: true };
  });

  // ---- 読んだ記録 ----
  r.get("/api/projects/:id/reads", ({ params }) => ({ reads: ws.get(params.id!).reads.list() }));
  r.post("/api/projects/:id/reads", async ({ params, req }) => {
    const body = await readJsonBody<{ path?: string; read?: boolean }>(req);
    return { reads: ws.get(params.id!).reads.set(String(body.path ?? ""), !!body.read) };
  });
  r.delete("/api/projects/:id/reads", ({ params }) => ({ reads: ws.get(params.id!).reads.clear() }));

  // ---- 学ぶ: 日本語訳・コードツアー・用語集 ----
  r.get("/api/projects/:id/ja", ({ params, query }) => ({ ja: ws.get(params.id!).ja.get(query.get("path") ?? "") }));
  // まとめて日本語化
  r.get("/api/projects/:id/ja-batch", ({ params }) => ws.get(params.id!).jaBatch.state());
  r.post("/api/projects/:id/ja-batch/start", async ({ params, req }) => {
    const body = (await readJsonBody(req)) as { mode?: string; model?: string; grain?: string };
    const mode = body.mode === "stale" || body.mode === "changed" ? body.mode : "missing";
    const b = ws.get(params.id!).jaBatch;
    await b.start(mode, modelOf(body.model), body.grain === "normal" ? "normal" : "fine");
    return b.state();
  });
  r.post("/api/projects/:id/ja-batch/stop", ({ params }) => {
    const b = ws.get(params.id!).jaBatch;
    b.stop();
    return b.state();
  });
  r.post("/api/projects/:id/ja-batch/reset", ({ params }) => {
    const b = ws.get(params.id!).jaBatch;
    b.reset();
    return b.state();
  });
  r.get("/api/projects/:id/ja-list", ({ params }) => ({ states: ws.get(params.id!).ja.states() }));
  r.post("/api/projects/:id/ja", async ({ params, req }) => {
    const body = await readJsonBody<{ path?: string; grain?: string; model?: string }>(req);
    const grain = body.grain === "normal" ? "normal" : "fine";
    return { ja: ws.get(params.id!).ja.start(String(body.path ?? ""), grain, modelOf(body.model)) };
  });
  r.delete("/api/projects/:id/ja", ({ params, query }) => {
    ws.get(params.id!).ja.remove(query.get("path") ?? "");
    return { ok: true };
  });

  r.get("/api/projects/:id/tours", async ({ params }) => {
    const p = ws.get(params.id!);
    return { tours: await p.tours.listAll(p.info.isGit), ideas: p.profile().tourIdeas ?? [] };
  });
  r.post("/api/projects/:id/tours", async ({ params, req }) => {
    const body = await readJsonBody<{ topic?: string; model?: string }>(req);
    return { tour: ws.get(params.id!).tours.start(String(body.topic ?? ""), modelOf(body.model)) };
  });
  // できあがったステップのツアー（処理の流れから）
  r.post("/api/projects/:id/tours/built", async ({ params, req }) => {
    const body = await readJsonBody<{ topic?: string; title?: string; overview?: string; steps?: unknown[] }>(req);
    return { tour: ws.get(params.id!).tours.saveBuilt(body) };
  });
  r.delete("/api/projects/:id/tours/:tid", ({ params }) => {
    ws.get(params.id!).tours.remove(params.tid!);
    return { ok: true };
  });

  // コードの変換（TypeScript → JavaScript・やさしい書き方）。ルールの md はアプリのフォルダの rules/ に 1 つずつ
  const kindOf = (v: unknown) => {
    if (!isConvertKind(v)) throw new HttpError(400, "変換の種類が正しくありません");
    return v;
  };
  const ruleKindOf = (v: unknown) => {
    if (!isRuleKind(v)) throw new HttpError(400, "ルールのある変換ではありません（JavaScript にするのは AI を使わないので、ルールはありません）");
    return v;
  };
  r.get("/api/projects/:id/convert", ({ params, query }) => ws.get(params.id!).convert.state(kindOf(query.get("kind")), query.get("path") ?? ""));
  r.post("/api/projects/:id/convert", async ({ params, req }) => {
    const body = await readJsonBody<{ kind?: string; path?: string; model?: string }>(req);
    return { result: await ws.get(params.id!).convert.start(kindOf(body.kind), String(body.path ?? ""), modelOf(body.model)) };
  });
  // ---- Claude の使用量（アカウントごとに 1 つ。上の帯に出す） ----
  r.get("/api/claude-usage", () => ({ usage: usageStore(dataHome).get() }));

  r.get("/api/convert-rules/:kind", ({ params }) => readRules(rulesDir, ruleKindOf(params.kind)));
  r.post("/api/convert-rules/:kind", async ({ params, req }) => {
    const body = await readJsonBody<{ text?: string }>(req);
    return saveRules(rulesDir, ruleKindOf(params.kind), String(body.text ?? ""));
  });

  // 前提知識（本体のものに、このリポジトリの例と profile の primer を足したもの）
  r.get("/api/projects/:id/primer", ({ params }) => {
    const p = ws.get(params.id!);
    return { categories: primerFor(p.profile(), p.files.list()) };
  });
  // 組み込み・ライブラリの関数と、早見表の書き方の、このリポジトリでの使われ方
  r.get("/api/projects/:id/usage", ({ params }) => ws.get(params.id!).usage.get());
  r.get("/api/projects/:id/glossary", ({ params }) => ws.get(params.id!).glossary.state());
  r.post("/api/projects/:id/glossary", async ({ params, req }) => {
    const body = await readJsonBody<{ term?: string; aliases?: string[]; desc?: string }>(req);
    return { entry: ws.get(params.id!).glossary.add(body) };
  });
  r.post("/api/projects/:id/glossary/generate", async ({ params, req }) => {
    const body = await readJsonBody<{ model?: string }>(req);
    ws.get(params.id!).glossary.generate(modelOf(body.model));
    return ws.get(params.id!).glossary.state();
  });
  r.patch("/api/projects/:id/glossary/:gid", async ({ params, req }) => {
    const body = await readJsonBody<{ term?: unknown; aliases?: unknown; desc?: unknown }>(req);
    return { entry: ws.get(params.id!).glossary.update(params.gid!, body) };
  });
  r.delete("/api/projects/:id/glossary/:gid", ({ params }) => {
    ws.get(params.id!).glossary.remove(params.gid!);
    return { ok: true };
  });

  // ---- コードの移動: 定義へ移動・実装へ移動・参照・ホバー・名前で探す ----
  const position = (query: URLSearchParams) => {
    const line = Number(query.get("line"));
    const col = Number(query.get("col"));
    if (!(line >= 1 && col >= 1)) throw new HttpError(400, "行と桁を 1 から数えて渡してください");
    return { path: query.get("path") ?? "", line, col };
  };
  r.get("/api/projects/:id/nav/hover", ({ params, query }) => {
    const p = position(query);
    return ws.get(params.id!).nav.hover(p.path, p.line, p.col);
  });
  r.get("/api/projects/:id/nav/calls", ({ params, query }) => {
    const p = position(query);
    return ws.get(params.id!).nav.calls(p.path, p.line, p.col, query.get("dir") === "out" ? "out" : "in");
  });
  r.get("/api/projects/:id/nav/symbols", ({ params, query }) => ws.get(params.id!).nav.symbols(query.get("q") ?? ""));
  r.get("/api/projects/:id/nav/:kind", ({ params, query }) => {
    const kind = params.kind;
    if (kind !== "definition" && kind !== "implementation" && kind !== "references") throw new HttpError(404, "ない道です");
    const p = position(query);
    return ws.get(params.id!).nav.locate(kind, p.path, p.line, p.col);
  });
}
