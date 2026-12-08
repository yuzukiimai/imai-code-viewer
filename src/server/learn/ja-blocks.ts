// 日本語訳のまとまり（JaBlock）を整える、Claude を使わない処理。
import type { JaBlock } from "../../shared/types.ts";

/** Claude の答えを、行の範囲を正しくし、重なりを除いて並べる */
export function cleanBlocks(res: unknown, lineCount: number): JaBlock[] {
  const raw = Array.isArray(res) ? res : ((res as { blocks?: unknown[] })?.blocks ?? []);
  const list = raw
    .map((b): JaBlock | null => {
      const o = (b ?? {}) as Record<string, unknown>;
      const start = Math.max(1, Math.min(Number(o.start) || 0, lineCount));
      const end = Math.max(start, Math.min(Number(o.end) || start, lineCount));
      return o.ja ? { start, end, ja: String(o.ja) } : null;
    })
    .filter((b): b is JaBlock => !!b)
    .sort((a, b) => a.start - b.start);
  const out: JaBlock[] = [];
  for (const b of list) {
    const prev = out.at(-1);
    if (prev && b.start <= prev.end) b.start = prev.end + 1;
    if (b.start <= b.end) out.push(b);
  }
  return out;
}

/** 訳さなくてよい行（空行・コメントだけの行・閉じ括弧だけの行）でなければ true */
export function isCodeLine(line: string): boolean {
  const t = line.trim();
  return !!t && !/^(\/\/|\/\*|\*|#|<!--)/.test(t) && !/^[)}\]>;,]+[;,]?$/.test(t);
}

/** どのまとまりにも入っていないコードの行の範囲（前後の空行・コメントは除く） */
export function gapsOf(blocks: JaBlock[], lines: string[]): [number, number][] {
  const cov = new Array<boolean>(lines.length + 1).fill(false);
  for (const b of blocks) for (let i = b.start; i <= b.end; i++) cov[i] = true;
  const isCode = (i: number) => isCodeLine(lines[i - 1] ?? "");
  const gaps: [number, number][] = [];
  let i = 1;
  while (i <= lines.length) {
    if (cov[i]) {
      i++;
      continue;
    }
    let s = i;
    while (i <= lines.length && !cov[i]) i++;
    let e = i - 1;
    while (s <= e && !isCode(s)) s++;
    while (e >= s && !isCode(e)) e--;
    if (s <= e) gaps.push([s, e]);
  }
  return gaps;
}

/** まとまりの間の隙間（空行・コメント）を前のまとまりにつなげて、切れ目なく並べる */
export function fillBlank(blocks: JaBlock[], lines: string[]): JaBlock[] {
  if (!blocks.length) return blocks;
  const out = blocks.map((b) => ({ ...b }));
  out[0]!.start = 1;
  for (let k = 0; k < out.length; k++) {
    const next = out[k + 1];
    const until = next ? next.start - 1 : lines.length;
    let ok = true;
    for (let i = out[k]!.end + 1; i <= until; i++) if (isCodeLine(lines[i - 1] ?? "")) ok = false;
    if (ok) out[k]!.end = until;
  }
  return out;
}

/** 行を size 行ずつの範囲に分ける */
export function chunksOf(lineCount: number, size: number): [number, number][] {
  const out: [number, number][] = [];
  for (let s = 1; s <= lineCount; s += size) out.push([s, Math.min(s + size - 1, lineCount)]);
  return out;
}
