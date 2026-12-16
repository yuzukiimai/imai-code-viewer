// 前提知識（本体の shared/primer-data.ts）に、そのプロジェクトの「このリポジトリでは」の例と、profile.json の primer を足す。
// - 本体の項目の auto（ファイルのパスの正規表現）で、最初に合ったファイルを例にする（短いパスほど先）
// - profile の examples は、その項目の例の先頭に足す。categories は分野ごと足す（分野の id が同じなら項目を足す）。
//   項目の id が本体と同じなら、書いた欄（term・one・body・like など）だけ置き換える
// - 例のファイルが無ければ出さない
import { PRIMER } from "../../shared/primer-data.ts";
import type { PrimerCategory, PrimerItem } from "../../shared/types.ts";
import type { Profile } from "../projects/profile.ts";

export function primerFor(profile: Profile, files: string[]): PrimerCategory[] {
  const set = new Set(files);
  const sorted = [...files].sort((a, b) => a.split("/").length - b.split("/").length || a.length - b.length || a.localeCompare(b));
  const pp = profile.primer;
  const out: PrimerCategory[] = PRIMER.map((c) => ({
    ...c,
    items: c.items.map(({ auto, ...it }): PrimerItem => {
      // Object.hasOwn: id が constructor などでも、Object の中身を拾わないように
      const repo: NonNullable<PrimerItem["repo"]> = pp && Object.hasOwn(pp.examples, it.id) ? [...pp.examples[it.id]!] : [];
      for (const [label, re, find] of auto ?? []) {
        if (repo.some((r) => r.label === label)) continue;
        const rx = new RegExp(re);
        const f = sorted.find((x) => rx.test(x) && !x.includes("node_modules/"));
        if (f && !repo.some((r) => r.path === f)) repo.push({ label, path: f, find });
      }
      return { ...it, repo };
    }),
  }));
  for (const c of pp?.categories ?? []) {
    const add: PrimerItem[] = [];
    for (const it of c.items) {
      // 本体と同じ id の項目は、書いた欄だけ置き換える（例は足す）。業務に合わせて言い直すため
      const cur = out.flatMap((x) => x.items).find((x) => x.id === it.id);
      if (cur) overwrite(cur, it);
      else if (it.term) add.push(it);
    }
    const same = out.find((x) => x.id === c.id);
    if (same) same.items.push(...add);
    else if (add.length) out.push({ ...c, title: c.title || c.id, items: add });
  }
  // 無いファイルの例は出さない（フォルダなら、その下にファイルがあれば出す）
  for (const c of out) for (const it of c.items) it.repo = (it.repo ?? []).filter((r) => set.has(r.path) || files.some((f) => f.startsWith(`${r.path.replace(/\/$/, "")}/`)));
  return out;
}

/** 本体の項目を、profile の項目の書いた欄で置き換える。例（repo）と関係する項目（see）・言葉（keys）は足す */
function overwrite(cur: PrimerItem, it: PrimerItem) {
  for (const k of ["term", "en", "one", "body", "code", "like"] as const) if (it[k]) cur[k] = it[k]!;
  if (it.repo?.length) cur.repo = [...it.repo, ...(cur.repo ?? []).filter((r) => !it.repo!.some((x) => x.path === r.path))];
  if (it.see?.length) cur.see = [...new Set([...(cur.see ?? []), ...it.see])];
  if (it.keys?.length) cur.keys = [...new Set([...(cur.keys ?? []), ...it.keys])];
}
