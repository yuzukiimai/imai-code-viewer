// 日本語訳を、コードの横に並べるための区切り。1〜行数の全部の行を、訳のまとまりごとに切れ目なく分ける。
// 訳の無い行は、訳の無いまとまり（ja が undefined）にする。
import type { JaBlock } from "../../../shared/types.ts";

export type JaGroup = { start: number; end: number; ja?: string };

export function groupLines(lineCount: number, blocks: JaBlock[]): JaGroup[] {
  const out: JaGroup[] = [];
  let next = 1;
  for (const b of [...blocks].sort((a, c) => a.start - c.start)) {
    const start = Math.max(b.start, next);
    const end = Math.min(b.end, lineCount);
    if (start > end) continue;
    if (start > next) out.push({ start: next, end: start - 1 });
    out.push({ start, end, ja: b.ja });
    next = end + 1;
  }
  if (next <= lineCount) out.push({ start: next, end: lineCount });
  return out;
}
