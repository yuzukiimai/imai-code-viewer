// 1 つのプロジェクトの、コードツアー。テーマを渡すと、Claude がコードを読んで 5〜10 ステップの案内を作る。
// tours.json に保存する。ステップの行は、今のファイルの行数に収める。
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { ServerEvent, Tour, TourStep } from "../../shared/types.ts";
import type { Config } from "../config.ts";
import { runClaudeJson } from "../claude/json-job.ts";
import { jobSystemPrompt } from "../claude/prompts.ts";
import type { FileSource } from "../files/file-source.ts";
import { HttpError } from "../http/respond.ts";
import type { Profile } from "../projects/profile.ts";
import { readJsonFile, writeJsonFile } from "../store/json-file.ts";
import { openBase } from "./map-fix-service.ts";
import { buildProfileTours } from "./profile-tours.ts";

export type TourDeps = {
  config: Config;
  root: string;
  dataDir: string;
  files: FileSource;
  profile: () => Profile;
  models: { id: string; label: string }[];
  emit: (e: ServerEvent) => void;
};

export function createTourService(deps: TourDeps) {
  const file = join(deps.dataDir, "tours.json");
  let tours = readJsonFile<Tour[]>(file, []);
  for (const t of tours) if (t.status === "pending") Object.assign(t, { status: "error", error: "サーバーが止まったため、途中で終わりました" });
  const save = () => {
    writeJsonFile(file, tours);
    deps.emit({ type: "tours-changed" });
  };
  const lineCount = (path: string) => {
    const r = deps.files.read(path);
    return "text" in r ? r.text.split("\n").length : 0;
  };

  /** Claude の答えを、今あるファイルと行に合うステップだけにする */
  function cleanSteps(res: unknown): TourStep[] {
    const raw = (res as { steps?: unknown[] })?.steps;
    return (Array.isArray(raw) ? raw : [])
      .map((s): TourStep | null => {
        const o = (s ?? {}) as Record<string, unknown>;
        const path = String(o.path ?? "").replace(/^\.?\//, "");
        const n = deps.files.has(path) ? lineCount(path) : 0;
        if (!n) return null;
        const startLine = Math.max(1, Math.min(Number(o.startLine) || 1, n));
        const endLine = Math.max(startLine, Math.min(Number(o.endLine) || startLine, n));
        return { path, startLine, endLine, title: String(o.title ?? ""), explanation: String(o.explanation ?? "") };
      })
      .filter((s): s is TourStep => !!s);
  }

  /** profile.json に書いたツアー。比べる元と比べるのは git のフォルダだけ */
  async function fromProfile(isGit: boolean): Promise<Tour[]> {
    const p = deps.profile();
    if (!p.tours?.length) return [];
    const base = isGit ? await openBase(deps.root, p.map?.baseRef).catch(() => null) : null;
    return buildProfileTours(
      p.tours,
      (path) => {
        if (!deps.files.has(path)) return null;
        const r = deps.files.read(path);
        return "text" in r ? r.text : null;
      },
      base && !("error" in base) ? base : null,
    );
  }

  return {
    list: () => tours,
    /** 一覧に出すもの（作ったツアーと、profile.json に書いたツアー） */
    async listAll(isGit: boolean): Promise<Tour[]> {
      return [...tours, ...(await fromProfile(isGit))];
    },
    start(topic: string, model: string): Tour {
      const t0 = topic.trim();
      // 長すぎるテーマは切らずに断る（300 字）
      if (!t0 || t0.length > 300) throw new HttpError(400, "テーマが空か、長すぎます（300 字まで）");
      const t: Tour = {
        id: randomUUID(),
        topic: t0,
        status: "pending",
        createdAt: new Date().toISOString(),
        model: deps.models.find((m) => m.id === model)?.label ?? "既定",
      };
      tours.push(t);
      save();
      const prompt = `このフォルダのコードを初学者に案内する「コードツアー」を作ってください。
テーマ: ${t0}

- テーマの処理の流れに沿って実際にコードを読み、流れの順に 5〜10 個のステップを選ぶ
- 各ステップは 1 つのファイルの数行〜数十行を指す。startLine・endLine は、実際にファイルを Read して正しい行番号を書く
- explanation には、そのコードが流れの中で何をしているか、前のステップとどうつながるかを、初学者向けに 3〜6 文で書く。Markdown を使ってよい。ファイルを示すときは \`パス:行\` の形で書く
- 次の形の JSON だけを出力する
{"title": "ツアーの題名", "overview": "全体の流れの説明（2〜4文）", "steps": [{"path": "フォルダのルートからのパス", "startLine": 1, "endLine": 10, "title": "ステップの見出し", "explanation": "説明"}]}`;
      runClaudeJson(prompt, { config: deps.config, root: deps.root, system: jobSystemPrompt(deps.profile()), model })
        .then((r) => {
          const steps = cleanSteps(r);
          if (!steps.length) throw new Error("使えるステップがありませんでした。テーマを変えて試してください");
          const o = r as Record<string, unknown>;
          Object.assign(t, { status: "done", title: String(o.title ?? t0), overview: String(o.overview ?? ""), steps });
        })
        .catch((e: Error) => Object.assign(t, { status: "error", error: e.message }))
        .finally(() => {
          if (tours.includes(t)) save();
        });
      return t;
    },
    /** できあがったステップをそのまま保存する（処理の流れから作るツアー。AI は使わない）。同じテーマのものは置き換える */
    saveBuilt(body: { topic?: unknown; title?: unknown; overview?: unknown; steps?: unknown }): Tour {
      const topic = String(body.topic ?? "").trim().slice(0, 500);
      if (!topic) throw new HttpError(400, "テーマがありません");
      const steps = cleanSteps({ steps: body.steps }).slice(0, 60);
      if (!steps.length) throw new HttpError(400, "使えるステップがありません");
      const t: Tour = { id: randomUUID(), topic, status: "done", createdAt: new Date().toISOString(), model: "コードからたどった", title: String(body.title ?? topic), overview: String(body.overview ?? ""), steps };
      tours = [...tours.filter((x) => x.topic !== topic), t];
      save();
      return t;
    },
    remove(id: string) {
      if (id.startsWith("profile-")) throw new HttpError(400, "profile.json に書いたツアーは、画面からは消せません");
      const before = tours.length;
      tours = tours.filter((t) => t.id !== id);
      if (tours.length === before) throw new HttpError(404, "ツアーがありません");
      save();
    },
  };
}

export type TourService = ReturnType<typeof createTourService>;
