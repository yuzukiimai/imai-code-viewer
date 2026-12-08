// 全体の地図の説明（profile の map）が、今のコードと合っているかを確かめ、Claude に直し案を作らせる。
// - 確かめる相手は「比べる元」（map.baseRef。無ければ既定のブランチ）のコミット。今いるブランチや手元の変更とは比べない
//   （説明は、みんなが使うブランチのコードに合わせて書くもののため）
// - 確かめるもの: リンク・例の抜粋のファイルがあるか、目印（find）の文字があるか、文の中の `名前` がコードのどこかにあるか
// - 直し案は欄（ひとことで・本文など）ごと。反映すると map-fix.json に残し、地図を出すときに当てる（profile.json は書き換えない）
import { join } from "node:path";
import { mapSegments, proseNames, withOverrides } from "../../shared/map-guide.ts";
import type { MapCheck, MapFixState, MapGuide, MapProblem, ServerEvent } from "../../shared/types.ts";
import type { Config } from "../config.ts";
import { runClaudeJson } from "../claude/json-job.ts";
import { jobSystemPrompt } from "../claude/prompts.ts";
import { git } from "../git/run.ts";
import { defaultBaseRef, isSafeRefName, revParse } from "../git/refs.ts";
import { HttpError } from "../http/respond.ts";
import type { Profile } from "../projects/profile.ts";
import { readJsonFile, writeJsonFile } from "../store/json-file.ts";

export type MapFixDeps = {
  config: Config;
  root: string;
  dataDir: string;
  profile: () => Profile;
  emit: (e: ServerEvent) => void;
};

const guideOf = (p: Profile): MapGuide => p.map ?? { sections: [] };

/** 比べる元（baseRef。無ければ既定のブランチ）のコミットを開く。ファイルの中身はそのコミットのもの（無ければ null） */
export async function openBase(root: string, baseRef: string | undefined): Promise<{ ref: string; commit: string; textOf: (path: string) => Promise<string | null> } | { error: string }> {
  const ref = baseRef && isSafeRefName(baseRef) ? baseRef : await defaultBaseRef(root);
  if (!ref) return { error: "比べる元のブランチが見つかりません（profile.json の map.baseRef で決められます）" };
  let commit: string;
  try {
    commit = await revParse(root, ref);
  } catch {
    return { error: `比べる元（${ref}）が見つかりません` };
  }
  const files = new Set((await git(root, ["ls-tree", "-r", "-z", "--name-only", commit])).split("\0").filter(Boolean));
  const texts = new Map<string, string | null>();
  const textOf = async (path: string) => {
    if (!texts.has(path)) texts.set(path, files.has(path) ? await git(root, ["show", `${commit}:${path}`]).catch(() => null) : null);
    return texts.get(path)!;
  };
  return { ref, commit, textOf };
}

/** 比べる元のコミットで、説明と合わない所を探す */
export async function checkMap(root: string, g: MapGuide): Promise<MapCheck> {
  const at = new Date().toISOString();
  const base = await openBase(root, g.baseRef);
  if ("error" in base) return { at, error: base.error };
  const { ref, commit, textOf } = base;
  const problems: MapProblem[] = [];
  const marks = new Set<string>();
  for (const [i, sec] of g.sections.entries()) {
    const targets = [...(sec.links ?? []), ...(sec.examples ?? []).flatMap((e) => e.pieces)];
    for (const t of targets) {
      const key = `${i}\n${t.path}\n${t.find ?? ""}`;
      if (marks.has(key)) continue;
      marks.add(key);
      const text = await textOf(t.path);
      if (text == null) problems.push({ section: i, kind: "file", path: t.path });
      else if (t.find && !text.split("\n").some((l) => l.includes(t.find!))) problems.push({ section: i, kind: "find", path: t.path, find: t.find });
    }
  }
  // 文の中の名前。まとめて 1 回の git grep で、見つかった名前を出させる
  const segs = mapSegments(g);
  const bySection = new Map<string, Set<number>>();
  for (const s of segs) for (const n of proseNames(s.text)) (bySection.get(n) ?? bySection.set(n, new Set()).get(n)!).add(s.section);
  const names = [...bySection.keys()].slice(0, 300);
  if (names.length) {
    const found = new Set(
      (await git(root, ["grep", "-o", "-h", "-w", "-F", "-I", ...names.flatMap((n) => ["-e", n]), commit]).catch(() => "")).split("\n").map((x) => x.trim()),
    );
    for (const n of names) if (!found.has(n)) for (const section of bySection.get(n)!) problems.push({ section, kind: "name", name: n });
  }
  return { at, ref, commit: commit.slice(0, 7), problems };
}

/** 問題を、人と Claude が読める 1 行にする */
export function problemText(p: MapProblem, g: MapGuide): string {
  const where = p.section < 0 ? "はじめに" : (g.sections[p.section]?.title ?? "");
  if (p.kind === "file") return `「${where}」: ファイル ${p.path} がありません`;
  if (p.kind === "find") return `「${where}」: ${p.path} に「${p.find}」がありません`;
  return `「${where}」: 名前 \`${p.name}\` がコードに見つかりません`;
}

export function createMapFixService(deps: MapFixDeps) {
  const file = join(deps.dataDir, "map-fix.json");
  const st = readJsonFile<MapFixState>(file, { overrides: {} });
  st.overrides ??= {};
  if (st.job?.status === "pending") st.job = { status: "error", error: "途中で止まりました", proposals: [] };
  const save = () => {
    writeJsonFile(file, st);
    deps.emit({ type: "map-fix-changed" });
  };
  const proposals = () => st.job?.proposals ?? [];
  const dropProposal = (id: string) => {
    if (st.job) st.job.proposals = proposals().filter((x) => x.id !== id);
  };

  return {
    state: (): MapFixState => st,
    /** 反映した直しを当てた説明 */
    guide: () => withOverrides(guideOf(deps.profile()), st.overrides),
    check: () => checkMap(deps.root, guideOf(deps.profile())),
    /** 合わない所がある章の文を渡して、直し案を作らせる */
    async start(model: string) {
      if (st.job?.status === "pending") throw new HttpError(409, "直し案を作っている途中です");
      const g = guideOf(deps.profile());
      const c = await checkMap(deps.root, g);
      if ("error" in c) throw new HttpError(400, c.error);
      if (!c.problems.length) throw new HttpError(400, "比べる元のコードと合わない所はありません");
      const sections = new Set(c.problems.map((p) => p.section));
      // 反映した直しがあれば、それを今の文として渡す
      const cur = withOverrides(g, st.overrides).guide;
      const segs = mapSegments(cur).filter((s) => sections.has(s.section));
      if (!segs.length) throw new HttpError(400, "直す文がありません（合わないのはリンクと例だけです。profile.json を直してください）");
      st.job = { status: "pending", model, proposals: [] };
      save();
      const prompt = `このリポジトリの「全体の地図」に、初学者向けにアーキテクチャ（設計の考え方）を説明した文があります。比べる元（${c.ref}、${c.commit}）のコードが変わったため、次の文が今のコードと合わなくなったかもしれません。

見つかったずれ:
${c.problems.map((p) => `- ${problemText(p, g)}`).join("\n")}

文（id ごと。Markdown）:
${segs.map((s) => `[${s.id}]（${s.title}）\n${s.text}`).join("\n\n")}

やること:
- 関係するファイルを Read・Grep で読み、今のコードを確かめる
- 今のコードと合わない文だけを直す。合っている文は返さない
- 直した文は、元の文と同じくらいの長さ・同じ文体（平易な日本語で、初学者向け）・同じ Markdown の形にする。コードの名前は \`名前\` と書く
- 推測で書かない。コードで確かめたことだけを書く
- 次の形の JSON だけを出力する: [{"id": "文の id", "text": "直した文", "reason": "何が変わったので、どう直したか（1 文）"}]`;
      const byId = new Map(segs.map((s) => [s.id, s]));
      runClaudeJson(prompt, { config: deps.config, root: deps.root, system: jobSystemPrompt(deps.profile()), model })
        .then((res) => {
          const list = (Array.isArray(res) ? res : [])
            .map((r) => (r ?? {}) as Record<string, unknown>)
            .filter((r) => byId.has(String(r.id)) && String(r.text ?? "").trim() && String(r.text).trim() !== byId.get(String(r.id))!.text)
            .map((r) => {
              const s = byId.get(String(r.id))!;
              return { id: s.id, section: s.title, before: s.text, after: String(r.text).trim(), reason: String(r.reason ?? "") };
            });
          st.job = { status: "done", model, at: new Date().toISOString(), proposals: list };
        })
        .catch((e: Error) => {
          st.job = { status: "error", error: e.message, proposals: [] };
        })
        .finally(save);
    },
    /** 直し案を反映する。before は profile の元の文（反映を重ねても、元の文と比べる） */
    apply(id: string) {
      const p = proposals().find((x) => x.id === id);
      if (!p) throw new HttpError(404, "その直し案はありません");
      const orig = mapSegments(guideOf(deps.profile())).find((s) => s.id === id);
      if (!orig) throw new HttpError(409, "元の文が無くなりました（profile.json が変わったようです）");
      st.overrides[id] = { text: p.after, before: orig.text, reason: p.reason, at: new Date().toISOString() };
      dropProposal(id);
      save();
    },
    dismiss(id: string) {
      dropProposal(id);
      save();
    },
    /** 反映した直しを取り消して、profile の文に戻す */
    revert(id: string) {
      if (!st.overrides[id]) throw new HttpError(404, "その直しはありません");
      delete st.overrides[id];
      save();
    },
  };
}

export type MapFixService = ReturnType<typeof createMapFixService>;
