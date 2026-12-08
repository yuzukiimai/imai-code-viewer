// 全体の地図のページで使う、文字の処理（画面とテストの両方から使う）。
// - liveSlice: 今のコードから、例のコードを切り出す（profile の map.sections の examples）
// - dirsFromDoc: 文書の Markdown の表から、フォルダの役割を読む（profile の map.dirsDoc）
// - mapSegments・proseNames・withOverrides: 説明が古くなっていないかを確かめ、直しを反映する
import type { MapFixState, MapGuide, MapPiece } from "./types.ts";

const LIVE_MAX = 24;
/** find の文字を含む最初の行から、block があればそのカッコの組の終わりまで、無ければ lines 行を切り出す（文字列の中のカッコは数えない、おおまかなもの） */
export function liveSlice(pc: MapPiece, lines: string[]): { text: string; start: number; end: number } | null {
  const i = lines.findIndex((l) => l.includes(pc.find));
  if (i < 0) return null;
  let end = i + Math.max(1, pc.lines ?? 1) - 1;
  if (pc.block) {
    const close = { "{": "}", "(": ")", "[": "]" }[pc.block];
    let depth = 0;
    let started = false;
    outer: for (let j = i; j < lines.length; j++) {
      for (let c = j === i ? lines[i]!.indexOf(pc.find) : 0; c < lines[j]!.length; c++) {
        const ch = lines[j]![c];
        if (ch === pc.block) (depth++, (started = true));
        else if (ch === close && started && --depth === 0) {
          end = j;
          break outer;
        }
      }
    }
  }
  end = Math.min(end, lines.length - 1);
  let body = lines.slice(i, end + 1);
  const ind = Math.min(...body.filter((l) => l.trim()).map((l) => l.match(/^\s*/)![0].length));
  body = body.map((l) => l.slice(Number.isFinite(ind) ? ind : 0));
  if (body.length > LIVE_MAX) body = [...body.slice(0, LIVE_MAX - 5), `…（${body.length - LIVE_MAX + 1} 行を省略）`, ...body.slice(-4)];
  return { text: body.join("\n"), start: i + 1, end: end + 1 };
}

export type DirRow = { path: string; cells: string[] };
/** Markdown の表のうち、1 列目がパス（`app/api/` など）のもの */
export function dirsFromDoc(text: string): { head: string[]; rows: DirRow[] } {
  const lines = text.split("\n");
  let head: string[] = [];
  const rows: DirRow[] = [];
  const cellsOf = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!/^\s*\|/.test(lines[i]!) || !/^\s*\|?\s*:?-{3,}/.test(lines[i + 1]!)) continue;
    const h = cellsOf(lines[i]!);
    const body: DirRow[] = [];
    for (let j = i + 2; j < lines.length && /^\s*\|/.test(lines[j]!); j++) {
      const c = cellsOf(lines[j]!);
      const p = c[0]?.match(/`([^`]+)`/)?.[1] ?? c[0]?.replace(/\*\*/g, "");
      if (p && /^[\w.@-]+(\/[\w.@*-]*)*\/?$/.test(p)) body.push({ path: p, cells: c.slice(1) });
    }
    if (body.length >= 2) {
      if (!head.length) head = h.slice(1);
      rows.push(...body);
    }
  }
  return { head, rows };
}


/** 説明の文の欄。直し案・反映の単位（段落ではなく欄ごと） */
export const MAP_TEXT_FIELDS = ["one", "like", "body", "without", "rules", "mistakes"] as const;
export type MapSegment = { id: string; section: number; title: string; text: string };

/** 説明の文を、欄ごとに並べる。id は "intro" か「章の番号.欄」（0.body など） */
export function mapSegments(g: MapGuide): MapSegment[] {
  const out: MapSegment[] = [];
  if (g.intro) out.push({ id: "intro", section: -1, title: "はじめに", text: g.intro });
  g.sections.forEach((sec, i) => {
    for (const f of MAP_TEXT_FIELDS) if (sec[f]) out.push({ id: `${i}.${f}`, section: i, title: sec.title, text: sec[f]! });
  });
  return out;
}

const COMMON = /^(api|web|lib|src|app|common|domain|routes|services|db|test|tests|true|false|null|undefined)$/;
/** 文の中の `名前` から、コードの名前（関数・型・定数など）らしいものを取り出す。ファイル名・短すぎるもの・よくある語は除く */
export function proseNames(text: string): string[] {
  const names = new Set<string>();
  for (const m of text.matchAll(/`([^`\n]+)`/g)) {
    const t = m[1]!.trim().replace(/\(\)$/, "");
    if (!/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(t) || /\.(ts|tsx|js|jsx|mjs|json|jsonc|md|ya?ml|css)$/.test(t)) continue;
    for (const part of t.split(".")) if (part.length >= 3 && !COMMON.test(part)) names.add(part);
  }
  return [...names];
}

/** 反映した直しを、説明に当てる。元の文（before）が今の profile の文と同じものだけ（profile を書き直したら、そちらを使う）。使った id も返す */
export function withOverrides(g: MapGuide, ov: MapFixState["overrides"]): { guide: MapGuide; fixed: string[] } {
  const fixed: string[] = [];
  const pick = (id: string, text: string | undefined) => {
    const o = ov[id];
    if (!text || !o || o.before !== text) return text;
    fixed.push(id);
    return o.text;
  };
  const guide: MapGuide = {
    ...g,
    intro: pick("intro", g.intro),
    sections: g.sections.map((sec, i) => {
      const s2 = { ...sec };
      for (const f of MAP_TEXT_FIELDS) s2[f] = pick(`${i}.${f}`, sec[f]);
      return s2;
    }),
  };
  return { guide, fixed };
}
