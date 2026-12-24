// 「Git」の差分のかたまりを、画面の行にする（部品から切り離した、ただの計算）。
export type Hunk = { oldStart: number; newStart: number; title: string; lines: string[] };
export type Row = { kind: "same" | "add" | "del" | "note"; text: string; old: number | null; new: number | null };

export function toRows(h: Hunk): Row[] {
  let o = h.oldStart;
  let n = h.newStart;
  return h.lines.map((l) => {
    const text = l.slice(1);
    if (l[0] === "+") return { kind: "add", text, old: null, new: n++ };
    if (l[0] === "-") return { kind: "del", text, old: o++, new: null };
    if (l[0] === "\\") return { kind: "note", text: "（ファイルの終わりに改行が無い）", old: null, new: null };
    return { kind: "same", text, old: o++, new: n++ };
  });
}

/** 左右に並べる。続いた「消した行・足した行」を前から順に組にし、余りは反対側を空ける */
export function toPairs<R extends { kind: Row["kind"] }>(rows: R[]): [R | null, R | null][] {
  const out: [R | null, R | null][] = [];
  let del: R[] = [];
  let add: R[] = [];
  const flush = () => {
    for (let i = 0; i < Math.max(del.length, add.length); i++) out.push([del[i] ?? null, add[i] ?? null]);
    del = [];
    add = [];
  };
  for (const r of rows) {
    if (r.kind === "del") {
      if (add.length) flush();
      del.push(r);
    } else if (r.kind === "add") add.push(r);
    else if (r.kind === "same") flush(), out.push([r, r]);
  }
  flush();
  return out;
}

/** 差分のタブの名前（map の値）: git:staged:<パス> / git:work:<パス> */
export const gitDiffKey = (path: string, staged: boolean) => `git:${staged ? "staged" : "work"}:${path}`;
export function parseGitDiffKey(map: string): { path: string; staged: boolean } | null {
  const m = /^git:(staged|work):(.+)$/s.exec(map);
  return m ? { staged: m[1] === "staged", path: m[2]! } : null;
}
