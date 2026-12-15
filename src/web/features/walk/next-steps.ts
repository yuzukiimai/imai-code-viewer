// 「たどる」で、今のファイルから進める先を決める（画面に依存しない。テストできるように切り出した）。
// 並び: 登録する URL・画面 → 呼ぶ URL → 値として使うファイル（import の行の順）→ interface の実装。型だけ・道具は more に
import type { FeatureInfo, FileSummary, ReadersResult } from "../../../shared/types.ts";

export type Next = { path: string; how: string; label: string; line?: number };

export function nextSteps(
  here: string,
  x: { starts: FeatureInfo[]; readers: ReadersResult | null; sum: FileSummary | null; has: (p: string) => boolean },
): { nexts: Next[]; more: Next[] } {
  const nexts: Next[] = [];
  const more: Next[] = [];
  const seen = new Set<string>();
  const add = (to: Next[], n: Next) => {
    const k = `${n.path}:${n.label}`;
    if (seen.has(k) || n.path === here || !x.has(n.path)) return;
    seen.add(k);
    to.push(n);
  };
  // 登録する URL・画面（起動の流れのファイル）
  for (const f of x.starts) for (const m of f.start?.mounts ?? []) if (m.at === here) add(nexts, { path: m.file, how: m.screen ? "画面を登録" : "URL を登録", label: m.prefix || "/" });
  for (const m of x.readers?.mounts ?? []) if (m.at === here) add(nexts, { path: m.file, how: "URL を登録", label: m.prefix || "/" });
  // 呼ぶ URL（画面 → API）
  for (const c of x.readers?.calls[here] ?? [])
    for (const r of (x.readers?.routes ?? []).filter((y) => y.method === c.method && y.url === c.url)) add(nexts, { path: r.file, how: "URL を呼ぶ", label: `${c.method} ${c.url}`, line: r.line });
  // 値として使うファイル（import の行の順）。型だけ・道具はたたむ。URL・画面で出したファイルは出さない
  const shown = new Set(nexts.map((n) => n.path));
  for (const u of [...(x.sum?.uses?.files ?? [])].sort((a, b) => a.line - b.line)) {
    if (shown.has(u.path)) continue;
    const names = [...new Set([...u.names, ...u.typeNames])].slice(0, 3).join("・");
    add(u.group === "follow" ? nexts : more, { path: u.path, how: u.group === "follow" ? "使う" : u.group === "type" ? "型だけ使う" : "道具", label: names });
  }
  // interface の実装
  for (const p of x.sum?.impls ?? []) add(nexts, { path: p, how: "実装", label: "" });
  return { nexts, more };
}
