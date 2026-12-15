// 1 つのプロジェクトの、コードの変換（TypeScript → JavaScript・やさしい書き方）。
// - JavaScript にする: AI は使わない（ts-to-js.ts）。速いので保存せず、読むたびに今のファイルから作る
// - やさしい書き方（easy）: ルールの md（convert-rules.ts）を毎回読み、コードと一緒に Claude に渡して書き直させる。
//   both は、AI なしで JavaScript にしてから、同じように Claude に頼む（ルールも easy.md）。
//   結果はファイルと種類ごとに 1 つだけ convert.json に保存する。作ったときの元のファイルとルールのハッシュを持ち、変わったら「古い」と出す
import { createHash } from "node:crypto";
import { join } from "node:path";
import { convertKindsFor, convertedName, CONVERT_LABEL } from "../../shared/convert.ts";
import type { ConvertKind, ConvertResult, ConvertState, ServerEvent } from "../../shared/types.ts";
import type { Config } from "../config.ts";
import { runClaudeText } from "../claude/json-job.ts";
import { convertSystemPrompt } from "../claude/prompts.ts";
import type { FileSource } from "../files/file-source.ts";
import { HttpError } from "../http/respond.ts";
import type { Profile } from "../projects/profile.ts";
import { readJsonFile, writeJsonFile } from "../store/json-file.ts";
import { readRules } from "./convert-rules.ts";
import { tsToJs } from "./ts-to-js.ts";

/** これより長いファイルは変換しない（答えが長くなりすぎて途中で切れるため） */
export const CONVERT_MAX_LINES = 1500;

export type ConvertDeps = {
  config: Config;
  root: string;
  dataDir: string;
  files: FileSource;
  profile: () => Profile;
  models: { id: string; label: string }[];
  emit: (e: ServerEvent) => void;
};

const hash = (s: string) => createHash("sha1").update(s).digest("hex");
const keyOf = (kind: ConvertKind, path: string) => `${kind}:${path}`;

const CODE_START = "<<<コード";
const CODE_END = "コード>>>";
const NOTES_START = "<<<変えたところ";
const NOTES_END = "変えたところ>>>";

/** Claude の答えから、コードと「変えたところ」を取り出す */
export function parseConvertAnswer(text: string): { code: string; notes: string } {
  const s = text.indexOf(`${CODE_START}\n`);
  const e = text.lastIndexOf(`\n${CODE_END}`);
  let code: string;
  if (s >= 0 && e > s) code = text.slice(s + CODE_START.length + 1, e);
  else {
    // 印が無いときは、コードのかたまり（```）を使う
    const m = text.match(/```[\w-]*\n([\s\S]*?)\n```/);
    if (!m) throw new Error("答えにコードがありませんでした");
    code = m[1]!;
  }
  // 印の中をさらに ``` で囲んでいたら外す
  const fenced = code.match(/^```[\w-]*\n([\s\S]*)\n```\s*$/);
  if (fenced) code = fenced[1]!;
  const ns = text.indexOf(NOTES_START);
  const ne = text.lastIndexOf(NOTES_END);
  const notes = ns >= 0 ? text.slice(ns + NOTES_START.length, ne > ns ? ne : undefined).trim() : "";
  return { code, notes };
}

export function createConvertService(deps: ConvertDeps) {
  const file = join(deps.dataDir, "convert.json");
  let store = readJsonFile<Record<string, ConvertResult>>(file, {});
  for (const r of Object.values(store)) if (r.status === "pending") Object.assign(r, { status: "error", error: "サーバーが止まったため、途中で終わりました" });
  const save = (path: string) => {
    writeJsonFile(file, store);
    deps.emit({ type: "convert-changed", path });
  };

  const readText = (path: string): string => {
    if (!deps.files.has(path)) throw new HttpError(404, "ファイルがありません");
    const r = deps.files.read(path);
    if (!("text" in r)) throw new HttpError(r.status ?? 400, r.error);
    return r.text;
  };
  const check = (kind: ConvertKind, path: string) => {
    if (!convertKindsFor(path).includes(kind)) throw new HttpError(400, kind === "easy" ? "JavaScript・TypeScript のファイルだけ変換できます" : "TypeScript のファイルだけ JavaScript にできます");
  };

  /** JavaScript にしたもの（AI を使わないので、その場で作る） */
  async function jsState(path: string): Promise<ConvertState> {
    const text = readText(path);
    const base = { kind: "js" as const, path, createdAt: new Date().toISOString(), model: "AI なし", sourceHash: hash(text), rulesHash: "" };
    try {
      const { code, via } = await tsToJs(path, text);
      const notes =
        via === "node"
          ? "- AI を使わず、Node の機能で型を消しました。空いている行・コメント・字下げは元のままです\n- 型だけの行（`interface`・`type`・型だけの import）は消しました"
          : "- AI を使わず、TypeScript のコンパイラ（tsc）で変換しました。`enum`・`namespace`・コンストラクタ引数のプロパティ・`.tsx` などは、型を消すだけでは JavaScript にならないためです\n- tsc が書き直すので、空いている行が消え、字下げが 4 文字になります";
      return { result: { ...base, status: "done", code, notes }, sourceChanged: false, rulesChanged: false };
    } catch (e) {
      return { result: { ...base, status: "error", error: (e as Error).message }, sourceChanged: false, rulesChanged: false };
    }
  }

  return {
    async state(kind: ConvertKind, path: string): Promise<ConvertState> {
      check(kind, path);
      if (kind === "js") return jsState(path);
      const result = store[keyOf(kind, path)] ?? null;
      if (!result || result.status !== "done") return { result, sourceChanged: false, rulesChanged: false };
      const text = deps.files.has(path) ? readText(path) : "";
      return {
        result,
        sourceChanged: hash(text) !== result.sourceHash,
        rulesChanged: hash(readRules(deps.config.rulesDir, "easy").text) !== result.rulesHash,
      };
    },
    /** Claude に書き直させる（やさしい書き方・JS＋やさしく。JavaScript にするだけなら state で作る） */
    async start(kind: ConvertKind, path: string, model: string): Promise<ConvertResult> {
      check(kind, path);
      if (kind === "js") throw new HttpError(400, "JavaScript にするのは AI を使わないので、作る手順は要りません");
      const key = keyOf(kind, path);
      if (store[key]?.status === "pending") return store[key]!;
      const text = readText(path);
      if (!text.trim()) throw new HttpError(400, "空のファイルです");
      const lines = text.split("\n").length;
      if (lines > CONVERT_MAX_LINES) throw new HttpError(400, `長すぎるファイルです（${lines} 行。${CONVERT_MAX_LINES} 行まで）`);
      const rules = readRules(deps.config.rulesDir, "easy").text;
      // both: まず AI なしで JavaScript にして、それを Claude に渡す
      let input = text;
      if (kind === "both") {
        try {
          input = (await tsToJs(path, text)).code;
        } catch (e) {
          throw new HttpError(400, `JavaScript にできませんでした: ${(e as Error).message}`);
        }
        // JavaScript にしている間に、同じものを作り始めていたら、そちらを返す
        const now = (): ConvertResult | undefined => store[key];
        if (now()?.status === "pending") return now()!;
      }
      const prev = store[key];
      const r: ConvertResult = {
        kind,
        path,
        status: "pending",
        createdAt: new Date().toISOString(),
        model: deps.models.find((m) => m.id === model)?.label ?? "既定",
        sourceHash: hash(text),
        rulesHash: hash(rules),
        // 作り直している間・失敗したときも、前の結果を見せる
        ...(prev?.code ? { code: prev.code, notes: prev.notes } : {}),
      };
      store[key] = r;
      save(path);
      const to = convertedName(path, kind);
      const prompt = `次のファイルのコードを、下の「変換の決まり」に従って「${CONVERT_LABEL.easy}」に書き直してください。
ファイル: ${path}${to !== path ? `（${kind === "both" ? "型を消して JavaScript にしたもの。書き直したあとの名前" : "書き直したあとの名前"}: ${to}）` : ""}

# 変換の決まり

${rules}

# 元のコード

${CODE_START}
${input}
${CODE_END}

# 出力の形

次の形だけを出力する。コードは ${"```"} で囲まない。
${CODE_START}
（書き直したコードの全部。途中を「…」などで省かない）
${CODE_END}
${NOTES_START}
（変えたところと、そのわけを、日本語の箇条書きで 3〜15 個ほど。同じ種類の変更は 1 つにまとめる。行を示すときは書き直したあとの行番号で「N 行目」と書く）
${NOTES_END}`;
      runClaudeText(prompt, { config: deps.config, root: deps.root, system: convertSystemPrompt(deps.profile()), model })
        .then((answer) => {
          const { code, notes } = parseConvertAnswer(answer);
          Object.assign(r, { status: "done", code, notes, error: undefined });
        })
        .catch((e: Error) => Object.assign(r, { status: "error", error: e.message }))
        .finally(() => {
          if (store[key] === r) save(path);
        });
      return r;
    },
  };
}

export type ConvertService = ReturnType<typeof createConvertService>;
