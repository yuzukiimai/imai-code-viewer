// 1 つのプロジェクトの、用語集。3 つの出どころをまとめて出す。
// - profile: プロファイル（profile.json の glossary）に書いたもの。画面からは消せない
// - auto: Claude がコードと文書から集めたもの
// - manual: 画面から手で足したもの
// auto と manual は glossary.json に保存する。
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { GlossaryEntry, GlossaryState, ServerEvent } from "../../shared/types.ts";
import type { Config } from "../config.ts";
import { runClaudeJson } from "../claude/json-job.ts";
import { jobSystemPrompt } from "../claude/prompts.ts";
import { HttpError } from "../http/respond.ts";
import type { Profile } from "../projects/profile.ts";
import { readJsonFile, writeJsonFile } from "../store/json-file.ts";

export type GlossaryDeps = {
  config: Config;
  root: string;
  dataDir: string;
  profile: () => Profile;
  emit: (e: ServerEvent) => void;
};

const cleanAliases = (v: unknown) => (Array.isArray(v) ? v.map(String).map((s) => s.trim()).filter(Boolean).slice(0, 10) : []);

export function createGlossaryService(deps: GlossaryDeps) {
  const file = join(deps.dataDir, "glossary.json");
  let saved = readJsonFile<GlossaryEntry[]>(file, []);
  let job: GlossaryState["job"];
  const save = () => {
    writeJsonFile(file, saved);
    deps.emit({ type: "glossary-changed" });
  };

  const entries = (): GlossaryEntry[] => {
    const fromProfile = (deps.profile().glossary ?? []).map((g, i): GlossaryEntry => ({ id: `profile-${i}`, ...g, source: "profile" }));
    const terms = new Set(fromProfile.map((g) => g.term.toLowerCase()));
    // 並びは足した順（はじめから入っている語 → 集めた語・手で足した語）
    return [...fromProfile, ...saved.filter((g) => !terms.has(g.term.toLowerCase()))];
  };

  return {
    state: (): GlossaryState => ({ entries: entries(), job }),
    add(body: { term?: unknown; aliases?: unknown; desc?: unknown }): GlossaryEntry {
      const term = String(body.term ?? "").trim().slice(0, 100);
      const desc = String(body.desc ?? "").trim().slice(0, 2000);
      if (!term || !desc) throw new HttpError(400, "用語と説明を書いてください");
      if (entries().some((g) => g.term.toLowerCase() === term.toLowerCase())) throw new HttpError(409, "同じ用語がもうあります");
      const g: GlossaryEntry = { id: randomUUID(), term, aliases: cleanAliases(body.aliases), desc, source: "manual" };
      saved.push(g);
      save();
      return g;
    },
    /** 直す。Claude が集めた用語を直したら、手で足したものにする（集め直しても上書きされない） */
    update(id: string, body: { term?: unknown; aliases?: unknown; desc?: unknown }): GlossaryEntry {
      const g = saved.find((x) => x.id === id);
      if (!g) throw new HttpError(404, "その用語は直せません（無いか、プロファイルに書いたものです）");
      const term = String(body.term ?? "").trim().slice(0, 100);
      const desc = String(body.desc ?? "").trim().slice(0, 2000);
      if (!term || !desc) throw new HttpError(400, "用語と説明を書いてください");
      if (entries().some((x) => x.id !== id && x.term.toLowerCase() === term.toLowerCase())) throw new HttpError(409, "同じ用語がもうあります");
      Object.assign(g, { term, desc, aliases: cleanAliases(body.aliases), source: "manual" });
      save();
      return g;
    },
    remove(id: string) {
      const before = saved.length;
      saved = saved.filter((g) => g.id !== id);
      if (saved.length === before) throw new HttpError(404, "その用語は消せません（無いか、プロファイルに書いたものです）");
      save();
    },
    /** Claude に、まだ無い用語を集めさせる */
    generate(model: string) {
      if (job?.status === "pending") throw new HttpError(409, "用語を集めている途中です");
      job = { status: "pending" };
      deps.emit({ type: "glossary-changed" });
      const known = entries().map((g) => g.term).join("、") || "（まだ無い）";
      const about = deps.profile().description?.trim();
      const prompt = `このフォルダ${about ? `（${about.replace(/\s+/g, " ").slice(0, 200)}）` : ""}のコードや文書（CLAUDE.md、README、docs/、コードのコメントなど）を読み、初学者がコードを読むときにつまずきそうな「業務の用語」と「このプロジェクト特有の技術用語」を集めて、用語集を作ってください。

- 20〜40 語。一般的なプログラミング用語（関数・変数など）は入れない
- すでにある用語は入れない: ${known}
- desc は、このプロジェクトの中で何を指すかを 1〜3 文で書く。書いてあることだけをもとにし、推測で書かない
- aliases には、コードの中での英語の名前（変数名・型名など）や別の言い方を入れる
- 次の形の JSON だけを出力する: [{"term": "用語", "aliases": ["別名"], "desc": "説明"}]`;
      runClaudeJson(prompt, { config: deps.config, root: deps.root, system: jobSystemPrompt(deps.profile()), model })
        .then((res) => {
          const have = new Set(entries().map((g) => g.term.toLowerCase()));
          let added = 0;
          for (const raw of Array.isArray(res) ? res : []) {
            const o = (raw ?? {}) as Record<string, unknown>;
            const term = String(o.term ?? "").trim();
            const desc = String(o.desc ?? "").trim();
            if (!term || !desc || have.has(term.toLowerCase())) continue;
            have.add(term.toLowerCase());
            saved.push({ id: randomUUID(), term, aliases: cleanAliases(o.aliases), desc, source: "auto" });
            added++;
          }
          job = { status: "done", added };
        })
        .catch((e: Error) => {
          job = { status: "error", error: e.message };
        })
        .finally(save);
    },
  };
}

export type GlossaryService = ReturnType<typeof createGlossaryService>;
