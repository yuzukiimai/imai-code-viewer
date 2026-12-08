// 1 つのプロジェクトの、コードの日本語訳。
// - 訳はファイルの中身のハッシュごとに ja/<hash>.json に保存する。中身が同じなら、前の訳をそのまま使う
//   （ブランチを行き来しても訳し直さない）
// - どのファイルに、どの中身の訳を付けたかは ja-index.json に残す。今の中身と違えば「古い」（stale）
// - 細かさ: fine は 1〜3 行ごと（120 行ずつに分けて訳す）、normal は意味のまとまりごと
// - 長いファイル（300 行より多い）は 300 行ずつに分け、Claude には訳す範囲の前後 150 行だけを渡す
// - 作り直している間・失敗したときも、前の訳（prevHash）を出しておく
import { createHash } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { JaBlock, JaGrain, JaState, ServerEvent } from "../../shared/types.ts";
import type { Config } from "../config.ts";
import { runClaudeJson } from "../claude/json-job.ts";
import { jobSystemPrompt } from "../claude/prompts.ts";
import type { FileSource } from "../files/file-source.ts";
import { HttpError } from "../http/respond.ts";
import type { Profile } from "../projects/profile.ts";
import { readJsonFile, writeJsonFile } from "../store/json-file.ts";
import { chunksOf, cleanBlocks, fillBlank, gapsOf } from "./ja-blocks.ts";

const FINE_CHUNK = 120;
const LONG_CHUNK = 300;
const CONTEXT_LINES = 150;
const PARALLEL = 3;

type IndexEntry = {
  hash: string;
  status: "pending" | "done" | "error";
  grain: JaGrain;
  model?: string;
  at: string;
  progress?: string;
  error?: string;
  /** 作り直す前にできていた訳の中身のハッシュ。作っている間・失敗したときに出す */
  prevHash?: string;
};
type CacheEntry = { hash: string; grain: JaGrain; model?: string; at: string; blocks: JaBlock[] };

export type TranslationDeps = {
  config: Config;
  root: string;
  dataDir: string;
  files: FileSource;
  profile: () => Profile;
  models: { id: string; label: string }[];
  emit: (e: ServerEvent) => void;
};

const hashOf = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 32);

export function createTranslationService(deps: TranslationDeps) {
  const indexFile = join(deps.dataDir, "ja-index.json");
  const index = readJsonFile<Record<string, IndexEntry>>(indexFile, {});
  const cacheFile = (hash: string) => join(deps.dataDir, "ja", `${hash}.json`);
  const saveIndex = (path: string) => {
    writeJsonFile(indexFile, index);
    deps.emit({ type: "ja-changed", path });
  };

  // サーバーが止まったときに作っている途中だった訳は、エラーにしておく
  for (const e of Object.values(index)) {
    if (e.status === "pending") Object.assign(e, { status: "error", error: "サーバーが止まったため、途中で終わりました" });
  }

  const readText = (path: string) => {
    const r = deps.files.read(path);
    if ("error" in r) throw new HttpError(r.status, r.error);
    return r.text;
  };

  function get(path: string): JaState {
    const text = readText(path);
    const cur = hashOf(text);
    const e = index[path];
    // 出す訳: 今の中身の訳（ほかの名前のファイルで作った訳でもよい）。無ければ前に作った訳（古い）
    const now = readJsonFile<CacheEntry | null>(cacheFile(cur), null);
    const oldHash = e?.status === "done" ? e.hash : e?.prevHash;
    const old = !now && oldHash ? readJsonFile<CacheEntry | null>(cacheFile(oldHash), null) : null;
    const shown = now ?? old;
    const view = shown ? { stale: !now, blocks: shown.blocks, at: shown.at } : {};
    if (e?.status === "pending") return { status: "pending", grain: e.grain, model: e.model, progress: e.progress, ...view };
    if (shown) {
      return { status: "done", grain: shown.grain, model: shown.model, ...view, ...(e?.status === "error" ? { error: e.error } : {}) };
    }
    if (e?.status === "error") return { status: "error", error: e.error };
    return { status: "none" };
  }

  /** 訳すときの分け方 */
  function plan(text: string, grain: JaGrain) {
    const lines = text.replace(/\n$/, "").split("\n");
    const long = lines.length > LONG_CHUNK;
    const size = grain === "fine" ? FINE_CHUNK : long ? LONG_CHUNK : lines.length;
    return { lines, long, chunks: chunksOf(lines.length, size) };
  }

  async function translate(path: string, text: string, grain: JaGrain, model: string, entry: IndexEntry): Promise<JaBlock[]> {
    const { lines, long, chunks } = plan(text, grain);
    const numbered = (a: number, b: number) => lines.slice(a - 1, b).map((l, i) => `${a + i}: ${l}`).join("\n");
    const rules =
      grain === "fine"
        ? `- 基本は 1 行（1 つの文や式）ごとに 1 つの説明を付ける。複数行にまたがる 1 つの文（長い関数呼び出しやオブジェクトなど）は、その行をまとめて 1 つにしてよい。1 つのまとまりは長くても 3 行まで
- 閉じ括弧だけの行（} や ); など）・空行・コメントだけの行は、訳さなくてよい
- 説明は 1〜2 文で短く書く。その行が何をしているかを、変数名や関数名の意味も日本語にして書く（例:「rest があれば年齢を、無ければ 0 を v に入れる」「受け取った一覧を、名前の順に並べ替える」）`
        : `- コードを意味のまとまり（数行〜十数行。import の並びや短い関数は 1 まとまりでよい）に分ける。空行やコメントだけの行を除き、すべての行がどれかのまとまりに入るようにする
- 各まとまりについて、そのコードが何をしているかを日本語の文で書く。コードを記号ごとに読み下すのではなく、変数名や関数名の意味も日本語にして、処理の手順として書く（例:「rest があれば年齢を、無ければ 0 を v に入れる」「ユーザーの一覧を取ってきて、名前の順に並べる」）。1 まとまり 1〜4 文`;
    const promptFor = ([s, e]: [number, number], extra = "", ctx: [number, number] = [s, e]) => `次のファイルのコードを、プログラミング初学者が読めるように「日本語に翻訳」してください。
ファイル: ${path}${long ? `（全部で ${lines.length} 行。長いので、下には訳す範囲の前後だけを載せている。ほかの部分が必要なら Read で読んでよい）` : ""}
訳す範囲: ${s}〜${e}行目${s === 1 && e === lines.length ? "（ファイル全体）" : "（ほかの行は文脈として読むだけで、訳さない）"}${extra}

${rules}
- 専門用語は初めて出たときに一言で説明する
- 業務の言葉はそのまま使ってよい
- 次の形の JSON だけを出力する: [{"start": 開始行, "end": 終了行, "ja": "日本語の説明"}]

コード（行番号付き）:
${long ? numbered(Math.max(1, ctx[0] - CONTEXT_LINES), Math.min(lines.length, ctx[1] + CONTEXT_LINES)) : numbered(1, lines.length)}`;
    const opts = { config: deps.config, root: deps.root, system: jobSystemPrompt(deps.profile()), model };

    // 同時に PARALLEL 個まで流す
    const pool = async <T,>(items: T[], fn: (x: T) => Promise<void>) => {
      let next = 0;
      const worker = async () => {
        while (next < items.length) await fn(items[next++]!);
      };
      await Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, worker));
    };

    const results: JaBlock[] = [];
    let done = 0;
    let firstError: unknown = null;
    await pool(chunks, async (c) => {
      try {
        const res = await runClaudeJson(promptFor(c), opts);
        results.push(...cleanBlocks(res, lines.length).filter((b) => b.start >= c[0] && b.end <= c[1]));
      } catch (e) {
        firstError ??= e;
      }
      done++;
      if (index[path] === entry) {
        entry.progress = `${done}/${chunks.length}`;
        saveIndex(path);
      }
    });
    if (!results.length) throw firstError ?? new Error("日本語訳を作れませんでした");

    // 訳の抜けたコードがあれば、その部分だけをもう一度訳してもらう
    let blocks = cleanBlocks(results, lines.length);
    const gaps = gapsOf(blocks, lines);
    if (gaps.length) {
      const groups = long ? chunks.map(([s, e]) => gaps.filter(([gs]) => gs >= s && gs <= e)).filter((g) => g.length) : [gaps];
      const more: JaBlock[] = [];
      await pool(groups, async (g) => {
        const ranges = g.map(([s, e]) => `${s}〜${e}行目`).join("、");
        const res = await runClaudeJson(
          promptFor([1, lines.length], `\nただし今回は、次の範囲だけを訳す（ほかの範囲はもう訳してある）: ${ranges}`, [g[0]![0], g.at(-1)![1]]),
          opts,
        ).catch(() => []);
        more.push(...cleanBlocks(res, lines.length).filter((b) => g.some(([s, e]) => b.start >= s && b.end <= e)));
      });
      blocks = cleanBlocks([...blocks, ...more], lines.length);
    }
    return fillBlank(blocks, lines);
  }

  /** 訳を作り始める。done は、訳ができたら（失敗したら）終わる */
  function launch(path: string, grain: JaGrain, model: string): { done: Promise<void> } {
    if (index[path]?.status === "pending") throw new HttpError(409, "この訳は作っている途中です");
    const text = readText(path);
    const hash = hashOf(text);
    const label = deps.models.find((m) => m.id === model)?.label ?? "既定";
    const before = index[path];
    const prevHash = before?.status === "done" ? before.hash : before?.prevHash;
    const entry: IndexEntry = { hash, status: "pending", grain, model: label, at: new Date().toISOString(), progress: `0/${plan(text, grain).chunks.length}`, prevHash };
    index[path] = entry;
    saveIndex(path);
    const done = translate(path, text, grain, model, entry)
      .then((blocks) => {
        writeJsonFile(cacheFile(hash), { hash, grain, model: label, at: new Date().toISOString(), blocks } satisfies CacheEntry);
        if (index[path] === entry) {
          index[path] = { hash, status: "done", grain, model: label, at: new Date().toISOString() };
          saveIndex(path);
        }
      })
      .catch((e: Error) => {
        if (index[path] === entry) {
          index[path] = { ...entry, status: "error", error: e.message };
          saveIndex(path);
        }
        throw e;
      });
    return { done };
  }

  return {
    get,
    start(path: string, grain: JaGrain, model: string): JaState {
      launch(path, grain, model).done.catch(() => {});
      return get(path);
    },
    /** 訳を作り、できるまで待つ（まとめて日本語化に使う）。失敗したら投げる */
    run: (path: string, grain: JaGrain, model: string) => launch(path, grain, model).done,
    /** 訳の状態だけを返す（訳の中身は読まない）。stale は、訳を作ったあとに中身が変わったもの */
    status(path: string): "none" | "pending" | "done" | "stale" | "error" {
      const e = index[path];
      if (e?.status === "pending") return "pending";
      const r = deps.files.read(path);
      if ("error" in r) return e?.status === "error" ? "error" : "none";
      const cur = hashOf(r.text);
      if (existsSync(cacheFile(cur))) return "done";
      if (e?.status === "done") return "stale";
      return e?.status === "error" ? "error" : "none";
    },
    /** 訳を作ったことのある（作っている）ファイル。中身は読まない */
    known: () => Object.entries(index).map(([path, e]) => ({ path, status: e.status })),
    /** このファイルの訳を消す。今の中身の訳と、前に付けた訳のファイルも消す */
    remove(path: string) {
      const hashes = [index[path]?.hash, index[path]?.prevHash, hashOf(readText(path))].filter((h): h is string => !!h);
      for (const h of hashes) rmSync(cacheFile(h), { force: true });
      delete index[path];
      saveIndex(path);
    },
    /** 訳を作ったことのあるファイルと、その状態（ツリーの印に使う）。今の中身の訳・古い訳・作っている途中・失敗 */
    states(): Record<string, "done" | "stale" | "pending" | "error"> {
      const out: Record<string, "done" | "stale" | "pending" | "error"> = {};
      for (const p of Object.keys(index)) {
        const s = this.status(p);
        if (s !== "none") out[p] = s;
      }
      return out;
    },
  };
}

export type TranslationService = ReturnType<typeof createTranslationService>;
