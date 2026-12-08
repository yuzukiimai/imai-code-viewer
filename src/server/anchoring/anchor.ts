// 質問やメモを、コードが変わったあとも正しい行に付け直す。
// 質問したときのコードの写し（snippet）が、今のファイルのどこにあるかを探す。
//   1. 写しと同じ並びの行（空白の違いは気にしない）。いくつもあれば、前の位置に近いもの
//   2. 見つからなければ、あいまいに探す: 写しの中身のある行の 6 割以上が、同じあたりにまとまっている所
//   3. それでも見つからなければ「コードが変わった」（outdated）にする
// git のフォルダなら、ファイルの名前が変わったことも git の記録から探す。
import { execFileSync } from "node:child_process";
import type { Anchored, AnchorState } from "../../shared/types.ts";

const norm = (l: string) => l.replace(/\s+/g, " ").trim();

export type Located = { start: number; end: number; exact: boolean };

export function locate(lines: string[], snippet: string, hint: number): Located | null {
  const want = snippet.split("\n").map(norm);
  while (want.length > 1 && !want.at(-1)) want.pop(); // 末尾の空行は比べない
  const n = want.length;
  if (!want.some((w) => w.length >= 1)) return null;
  const have = lines.map(norm);
  const nearer = (a: number, b: number | null) => b === null || Math.abs(a + 1 - hint) < Math.abs(b + 1 - hint);

  let best: number | null = null;
  for (let i = 0; i + n <= have.length; i++) {
    let ok = true;
    for (let k = 0; k < n; k++) if (have[i + k] !== want[k]) { ok = false; break; }
    if (ok && nearer(i, best)) best = i;
  }
  if (best !== null) return { start: best + 1, end: best + n, exact: true };

  // あいまいに: 行が足されたり、少し直されたりしても、だいたい同じならそこに付ける
  const sig = want.filter((w) => w.length >= 3);
  if (sig.length < 2) return null;
  const sigSet = new Set(sig);
  const span = n + Math.max(2, Math.ceil(n / 2));
  let top: { i: number; last: number; score: number } | null = null;
  for (let i = 0; i < have.length; i++) {
    if (!sigSet.has(have[i]!)) continue;
    const seen = new Set<string>();
    let last = i;
    for (let k = i; k < Math.min(have.length, i + span); k++) {
      const h = have[k]!;
      if (sigSet.has(h) && !seen.has(h)) { seen.add(h); last = k; }
    }
    const score = seen.size / sigSet.size;
    if (score < 0.6) continue;
    if (!top || score > top.score || (score === top.score && nearer(i, top.i))) top = { i, last, score };
  }
  if (!top) return null;
  // 写しの中で、最後の手がかりの行より後ろにある短い行（} など）の数だけ、終わりを延ばす
  const lastSig = want.reduce((a, w, k) => (w.length >= 3 ? k : a), 0);
  const tail = n - 1 - lastSig;
  return { start: top.i + 1, end: Math.min(have.length, Math.max(top.last + 1 + tail, top.i + n)), exact: false };
}

/** 名前が変わったファイルの、今の名前（無ければ null）。git log の R（名前の変更）を順にたどる */
export function createRenameLookup(root: string) {
  let cache = { at: 0, map: new Map<string, string>() };
  return (path: string, exists: (p: string) => boolean): string | null => {
    if (Date.now() - cache.at > 10_000) {
      const map = new Map<string, string>();
      try {
        const out = execFileSync("git", ["log", "-M", "--diff-filter=R", "--name-status", "--format=", "-n", "2000"], {
          cwd: root,
          maxBuffer: 16 * 1024 * 1024,
          stdio: ["ignore", "pipe", "ignore"],
        }).toString();
        // 新しい順に出るので、古い名前 → 新しい名前 を、最初に見たものだけ覚える
        for (const line of out.split("\n")) {
          const m = line.match(/^R\d*\t(.+)\t(.+)$/);
          if (m && !map.has(m[1]!)) map.set(m[1]!, m[2]!);
        }
      } catch {}
      cache = { at: Date.now(), map };
    }
    let p = path;
    for (let i = 0; i < 20 && cache.map.has(p); i++) p = cache.map.get(p)!;
    return p !== path && exists(p) ? p : null;
  };
}

export type AnchorDeps = {
  exists: (path: string) => boolean;
  readLines: (path: string) => string[] | null;
  renamedTo?: (path: string, exists: (p: string) => boolean) => string | null;
};

function setState(t: Anchored, state: AnchorState): boolean {
  if (t.anchor?.state === state) return false;
  t.anchor = { ...(t.anchor ?? {}), state };
  return true;
}

/** 1 つの質問・メモを付け直す。変わったら true（保存が要る） */
export function reanchor(t: Anchored, deps: AnchorDeps): boolean {
  if (!t.path || !t.startLine || !t.endLine || !t.snippet) return false;
  let path = t.path;
  let renamed = false;
  if (!deps.exists(path)) {
    const to = deps.renamedTo?.(path, deps.exists) ?? null;
    if (!to) return setState(t, "outdated");
    path = to;
    renamed = true;
  }
  const lines = deps.readLines(path);
  if (!lines) return setState(t, "outdated");
  const hit = locate(lines, t.snippet, t.startLine);
  if (!hit) {
    if (renamed) t.path = path;
    return setState(t, "outdated") || renamed;
  }
  if (!renamed && hit.start === t.startLine && hit.end === t.endLine) {
    if (t.anchor?.state === "outdated") {
      t.anchor = { state: "ok" };
      return true;
    }
    return false;
  }
  const from = t.anchor?.from ?? { path: t.path, start: t.startLine, end: t.endLine };
  t.path = path;
  t.startLine = hit.start;
  t.endLine = hit.end;
  t.anchor = { state: "moved", from };
  return true;
}

/** ファイルの読み出しから、付け直しに要る道具を作る。git のフォルダなら名前の変更もたどる */
export function createAnchorDeps(files: { has(p: string): boolean; read(p: string): { text: string } | { error: string } }, root: string, isGit: boolean): AnchorDeps {
  return {
    exists: (p) => files.has(p),
    readLines: (p) => {
      const r = files.read(p);
      return "text" in r ? r.text.split("\n") : null;
    },
    renamedTo: isGit ? createRenameLookup(root) : undefined,
  };
}
