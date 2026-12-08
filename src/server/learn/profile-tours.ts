// profile.json に書いたツアー（最初から入っているツアー。データが入口から画面に届くまで、など）。AI は使わない。
// - 手順ごとに、links の 1 つ（open。無ければ最初）を開く。行は今のファイルで、目印（find）を含む最初の行
// - ほかの links は、説明の下に「この段階のほかのコード」として並べる
// - 説明は手で書いたものなので、比べる元（map.baseRef か既定のブランチ）のコードで目印やファイルが無くなっていたら ⚠ を出す
// - 今のブランチにファイルが無い手順は飛ばし、概要にそう書く
import type { ProfileTour, Tour, TourStep } from "../../shared/types.ts";

type Base = { ref: string; textOf: (path: string) => Promise<string | null> } | null;

export async function buildProfileTours(tours: ProfileTour[], current: (path: string) => string | null, base: Base): Promise<Tour[]> {
  const inBase = async (l: { path: string; find?: string }) => {
    if (!base) return true;
    const t = await base.textOf(l.path);
    return t != null && (!l.find || t.split("\n").some((x) => x.includes(l.find!)));
  };
  const out: Tour[] = [];
  for (const [ti, t] of tours.entries()) {
    const steps: TourStep[] = [];
    const skipped: string[] = [];
    for (const [i, s] of t.steps.entries()) {
      const l = s.links[s.open ?? 0] ?? s.links[0]!;
      const text = current(l.path);
      if (text == null) {
        skipped.push(`${i + 1}. ${s.title}（${l.path}）`);
        continue;
      }
      const lines = text.split("\n");
      const idx = l.find ? lines.findIndex((x) => x.includes(l.find!)) : 0;
      const ln = Math.max(1, idx + 1);
      const others: string[] = [];
      for (const x of s.links) if (x !== l) others.push(`- \`${x.path}\`（${x.label}${(await inBase(x)) ? "" : `。⚠ ${base!.ref} で見つかりません`}）`);
      const stale = !(await inBase(l));
      const notes = [
        others.length ? `この段階のほかのコード:\n${others.join("\n")}` : "",
        idx < 0 ? `⚠ 目印「${l.find}」が今のファイルに見つかりません。ファイルの先頭を開きます。` : "",
        stale ? `⚠ 目印「${l.find ?? l.path}」が ${base!.ref} のコードに見つかりません。コードが変わって、この説明が古くなったかもしれません。` : "",
      ].filter(Boolean);
      steps.push({
        path: l.path,
        startLine: ln,
        endLine: Math.min(lines.length, ln + 5),
        title: `${stale || idx < 0 ? "⚠ " : ""}${i + 1}. ${s.title}`,
        explanation: [s.desc, ...notes].filter(Boolean).join("\n\n"),
      });
    }
    const overview = [t.overview ?? t.desc ?? "", skipped.length ? `⚠ 次の段階は、今のブランチにファイルが無いので飛ばしました: ${skipped.join("、")}` : ""].filter(Boolean).join("\n\n");
    out.push({ id: `profile-${ti}`, topic: t.title, title: t.title, status: "done", createdAt: "", overview, steps, source: "profile" });
  }
  return out;
}
