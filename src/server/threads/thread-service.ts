// 1 つのプロジェクトの、質問のスレッドを扱う。
// 保存（threads.json）、claude の実行、回答の途中経過の配信、行の付け直し。
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { ChildProcess } from "node:child_process";
import type { AnswerLength, NewThreadBody, ReplyBody, ServerEvent, Thread } from "../../shared/types.ts";
import { MODELS, modelOf, type Config } from "../config.ts";
import { READ_ONLY_TOOLS, spawnClaude } from "../claude/cli.ts";
import { fullPrompt, LENGTHS, lengthOf, systemPrompt } from "../claude/prompts.ts";
import { parseStreamLine, type StreamResult } from "../claude/stream.ts";
import { usageStore } from "../claude/usage.ts";
import { denyReadRules } from "../files/secrets.ts";
import type { FileSource } from "../files/file-source.ts";
import type { Profile } from "../projects/profile.ts";
import { readJsonFile, writeJsonFile } from "../store/json-file.ts";
import { HttpError } from "../http/respond.ts";
import { createAnchorDeps, reanchor } from "../anchoring/anchor.ts";

/** PDF のファイル（行ではなく、ファイル全体かページに質問する） */
const PDF_PATH = /\.pdf$/i;

export type ThreadServiceDeps = {
  config: Config;
  root: string;
  isGit: boolean;
  dataDir: string;
  files: FileSource;
  profile: () => Profile;
  emit: (e: ServerEvent) => void;
  /** 質問に足す、ブランチ・PR/MR の情報と差分（changes/change-prompt.ts）。無ければ足さない */
  changeContext?: (t: Thread) => Promise<string>;
};

const now = () => new Date().toISOString();
/** 文字が届くたびに送ると多すぎるので、この間隔にまとめて送る */
const LIVE_INTERVAL_MS = 80;

export function createThreadService(deps: ThreadServiceDeps) {
  const file = join(deps.dataDir, "threads.json");
  let threads = readJsonFile<Thread[]>(file, []);
  const running = new Map<string, ChildProcess>();
  let stopped = false;
  const live = new Map<string, { text: string; activity: string }>();
  const liveTimers = new Map<string, NodeJS.Timeout>();

  // サーバーが止まったときに回答待ちだった質問は、エラーにしておく
  for (const t of threads) {
    if (t.status === "pending") {
      t.status = "error";
      t.error = "サーバーが止まったため、回答が途中で終わりました。もう一度返信すれば聞き直せます。";
    }
  }

  const save = () => {
    writeJsonFile(file, threads);
    deps.emit({ type: "threads-changed" });
  };

  const pushLive = (id: string) => {
    if (liveTimers.has(id)) return;
    liveTimers.set(
      id,
      setTimeout(() => {
        liveTimers.delete(id);
        const l = live.get(id);
        if (l) deps.emit({ type: "live", id, ...l });
      }, LIVE_INTERVAL_MS),
    );
  };

  const find = (id: string) => {
    const t = threads.find((x) => x.id === id);
    if (!t) throw new HttpError(404, "スレッドがありません");
    return t;
  };

  const remove = (t: Thread) => {
    running.get(t.id)?.kill("SIGTERM");
    threads = threads.filter((x) => x !== t);
  };

  function run(t: Thread, model: string, length: AnswerLength) {
    // 続きの会話なら、最後の回答より後ろにある質問をまとめて送る
    const lastAnswer = t.messages.findLastIndex((m) => m.role === "claude");
    const pending = t.messages.slice(lastAnswer + 1).filter((m) => m.role === "user").map((m) => m.text);
    const prompt = t.sessionId ? pending.join("\n\n") : fullPrompt(t);
    t.status = "pending";
    t.startedAt = now();
    t.model = model;
    delete t.error;
    live.set(t.id, { text: "", activity: "考えています" });
    save();

    const args = [
      "--output-format", "stream-json", "--verbose", "--include-partial-messages",
      "--tools", READ_ONLY_TOOLS,
      "--allowedTools", READ_ONLY_TOOLS,
      "--disallowedTools", ...denyReadRules(deps.config.dataHome),
      "--append-system-prompt", systemPrompt(length, deps.profile()),
    ];
    if (t.sessionId) args.push("--resume", t.sessionId);
    if (model) args.push("--model", model);

    // 差分のあるフォルダ（ブランチ・PR/MR）では、その情報と差分を最初の質問の前に足す（続きの会話では、もう渡してある）
    const extra = t.sessionId || !deps.changeContext ? Promise.resolve("") : deps.changeContext(t).catch(() => "");
    void extra.then((ctx) => {
      // 待っている間に消された・プロジェクトを閉じたときは起こさない
      if (!stopped && threads.includes(t) && t.status === "pending") launch(ctx ? `${ctx}\n\n${prompt}` : prompt);
    });

    function launch(prompt: string) {
      const child = spawnClaude(deps.config.claudeCommand, args, prompt, deps.root);
      running.set(t.id, child);
      let buf = "";
      let stderr = "";
      let result: StreamResult | null = null;
      const onLine = (line: string) => {
        const u = parseStreamLine(line, deps.root);
        const l = live.get(t.id);
        if (u?.kind === "usage") return usageStore(deps.config.dataHome).note(u.info);
        if (!u || !l) return;
        if (u.kind === "reset") l.text = "";
        else if (u.kind === "text") { l.text += u.text; l.activity = ""; }
        else if (u.kind === "activity") l.activity = u.activity;
        else if (u.kind === "result") { result = u.result; return; }
        pushLive(t.id);
      };
      child.stdout.on("data", (d) => {
        buf += d;
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        lines.forEach(onLine);
      });
      child.stderr.on("data", (d) => { stderr += d; });
      const timer = setTimeout(() => child.kill("SIGTERM"), deps.config.claudeTimeoutMs);

      const alive = () => threads.includes(t);
      const fail = (msg: string) => {
        if (!alive()) return;
        t.status = "error";
        t.error = msg;
        save();
      };
      const done = () => {
        clearTimeout(timer);
        running.delete(t.id);
        live.delete(t.id);
      };
      // 起動に失敗すると error のあとに close も来るので、close で上書きしない
      let spawnFailed = false;
      child.on("error", (e) => {
        spawnFailed = true;
        done();
        fail(`claude を起動できませんでした: ${e.message}`);
      });
      child.on("close", (code, signal) => {
        if (spawnFailed) return;
        if (buf) onLine(buf);
        done();
        if (!alive()) return; // 回答待ちの間に消された
        const r = result as StreamResult | null;
        if (signal) return fail(`時間がかかりすぎたため止めました（${Math.round(deps.config.claudeTimeoutMs / 60000)}分）。質問を短くして試してください。`);
        if (!r) return fail(`回答を読み取れませんでした（終了コード ${code}）\n${stderr.slice(-800)}`);
        if (r.is_error) return fail(r.result || "claude がエラーを返しました");
        t.sessionId = r.session_id;
        const label = MODELS.find((m) => m.id === model)?.label;
        t.messages.push({
          role: "claude",
          text: r.result,
          at: now(),
          ...(label ? { model: label } : {}),
          ...(LENGTHS[length].label ? { length: LENGTHS[length].label } : {}),
        });
        t.status = "done";
        save();
      });
    }
  }

  const anchorDeps = createAnchorDeps(deps.files, deps.root, deps.isGit);

  return {
    /** 一覧を返す。コードが変わっていたら、先に行を付け直す */
    list(): Thread[] {
      let changed = false;
      for (const t of threads) changed = reanchor(t, anchorDeps) || changed;
      if (changed) save();
      return threads;
    },
    liveSnapshot: () => [...live].map(([id, l]) => ({ id, ...l })),

    create(body: NewThreadBody): Thread {
      const q = String(body.question ?? "").trim();
      if (!q) throw new HttpError(400, "質問が空です");
      const t: Thread = { id: randomUUID(), createdAt: now(), messages: [{ role: "user", text: q, at: now() }], status: "pending" };
      if (body.page === "home" || body.page === "changes" || body.page === "map") {
        t.page = body.page;
        if (body.sec) t.sec = String(body.sec).slice(0, 300);
        if (body.ref) t.ref = String(body.ref).slice(0, 300);
        if (body.secLabel) t.secLabel = String(body.secLabel).slice(0, 300);
        if (body.secText) t.snippet = String(body.secText).slice(0, 8000);
        if (body.file) t.file = String(body.file).slice(0, 500);
        if (body.review && t.page === "changes") t.review = String(body.review).slice(0, 300);
      } else if (body.path && PDF_PATH.test(String(body.path))) {
        // PDF: 中身は Claude が Read で読む（Claude Code の Read は PDF を読める）。行は無いので、ページだけ覚える
        if (!deps.files.has(String(body.path))) throw new HttpError(404, "ファイルがありません");
        t.path = String(body.path);
        const page = Math.trunc(Number(body.pdfPage));
        if (Number.isFinite(page) && page >= 1) t.pdfPage = Math.min(page, 100_000);
        if (t.pdfPage && body.pdfText) t.pdfText = String(body.pdfText).slice(0, 300);
      } else if (body.path) {
        const r = deps.files.read(String(body.path));
        if ("error" in r) throw new HttpError(r.status, r.error);
        t.path = String(body.path);
        if (body.startLine) {
          const lines = r.text.split("\n");
          const num = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : d);
          t.startLine = Math.max(1, Math.min(num(body.startLine, 1), lines.length));
          t.endLine = Math.max(t.startLine, Math.min(num(body.endLine ?? body.startLine, t.startLine), lines.length));
          t.snippet = lines.slice(t.startLine - 1, t.endLine).join("\n");
        }
      }
      threads.push(t);
      run(t, modelOf(body.model), lengthOf(body.length));
      return t;
    },

    reply(id: string, body: ReplyBody): Thread {
      const t = find(id);
      if (t.status === "pending") throw new HttpError(409, "回答を待っています");
      const q = String(body.question ?? "").trim();
      if (!q) throw new HttpError(400, "質問が空です");
      t.messages.push({ role: "user", text: q, at: now() });
      delete t.resolved; // 返信したら、また未解決に戻す
      run(t, modelOf(body.model), lengthOf(body.length));
      return t;
    },

    setResolved(id: string, resolved: boolean): Thread {
      const t = find(id);
      if (resolved) t.resolved = now();
      else delete t.resolved;
      save();
      return t;
    },

    remove(id: string) {
      remove(find(id));
      save();
    },

    removeAll() {
      for (const t of [...threads]) remove(t);
      save();
    },

    /** 質問 1 つ（とその回答）を消す。claude の会話の続きは使えなくなるので、次の返信は一から聞く */
    removeMessage(id: string, index: number): Thread | null {
      const t = find(id);
      if (t.status === "pending") throw new HttpError(409, "回答を待っている間は消せません");
      if (t.messages[index]?.role !== "user") throw new HttpError(400, "質問ではありません");
      t.messages.splice(index, t.messages[index + 1]?.role === "claude" ? 2 : 1);
      delete t.sessionId;
      delete t.error;
      t.status = "done";
      if (!t.messages.length) remove(t);
      save();
      return t.messages.length ? t : null;
    },

    stopAll() {
      stopped = true;
      for (const c of running.values()) c.kill("SIGTERM");
    },
  };
}

export type ThreadService = ReturnType<typeof createThreadService>;
