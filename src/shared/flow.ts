// 処理の流れ（server/lsp/flow.ts が作る木）を、画面に出す形にする（画面とテストの両方から使う）。
// - mainFlow: 「主な流れ」。置き場所（層）をまたぐ所と、テーブル・サーバー・データの流れに触る所だけを残し、間の関数は飛ばす
// - flowTotals: 木の中のテーブルの読み書き・呼ぶ URL・データの流れを、重ねずに集める
import type { FlowStep } from "./types.ts";

export function mainFlow(s: FlowStep, layerOf: (path: string) => string, parentLayer = "", isRoot = true): FlowStep[] {
  const layer = layerOf(s.path);
  const keep = isRoot || !!s.role || layer !== parentLayer || s.db.length > 0 || !!s.via || s.apis.length > 0 || s.signals.length > 0;
  const kids = s.children.flatMap((c) => mainFlow(c, layerOf, keep ? layer : parentLayer, false));
  // 飛ばした関数の子は、残した親の中で飛ばした関数を呼んでいる行から呼ばれたことにする
  return keep ? [{ ...s, children: kids }] : kids.map((k) => ({ ...k, callLine: s.callLine }));
}

export function countSteps(s: FlowStep): number {
  return 1 + s.children.reduce((a, c) => a + countSteps(c), 0);
}

export function flowTotals(root: FlowStep) {
  const db: FlowStep["db"] = [];
  const apis: FlowStep["apis"] = [];
  const signals: FlowStep["signals"] = [];
  const walk = (s: FlowStep) => {
    for (const x of s.db) if (!db.some((y) => y.op === x.op && y.table === x.table)) db.push(x);
    for (const x of s.apis) if (!apis.some((y) => y.method === x.method && y.url === x.url)) apis.push(x);
    for (const x of s.signals) if (!signals.some((y) => y.id === x.id && y.side === x.side)) signals.push(x);
    s.children.forEach(walk);
  };
  walk(root);
  return { db, apis, signals };
}

/** 「コードを続けて読む」の 1 つ。num は ① から。2 回目に出た関数は sameAs に最初の番号（中は出さない） */
export type ReadStep = { s: FlowStep; num: number; depth: number; parent: number | null; sameAs: number | null };
export function readSteps(tree: FlowStep, max = 40): ReadStep[] {
  const out: ReadStep[] = [];
  const numOf = new Map<string, number>();
  const walk = (s: FlowStep, depth: number, parent: number | null) => {
    if (out.length >= max) return;
    const key = `${s.path}:${s.line}`;
    const first = numOf.get(key);
    const num = out.length + 1;
    if (first === undefined) numOf.set(key, num);
    out.push({ s, num, depth, parent, sameAs: first ?? (s.again ? 0 : null) });
    if (first === undefined && !s.again) for (const c of s.children) walk(c, depth + 1, num);
  };
  walk(tree, 0, null);
  return out;
}
/** ①〜⑳、それより後は (21) */
export const circled = (n: number) => (n >= 1 && n <= 20 ? String.fromCharCode(0x245f + n) : `(${n})`);

/** 木を、上から順のコードツアーのステップにする（AI は使わない）。2 回目に出た関数は飛ばす */
export function flowTourSteps(tree: FlowStep, layerName: (path: string) => string, max = 40) {
  const steps: { path: string; startLine: number; endLine: number; title: string; explanation: string }[] = [];
  const seen = new Set<string>();
  const walk = (s: FlowStep) => {
    const key = `${s.path}:${s.line}`;
    if (steps.length >= max || s.again || seen.has(key)) return;
    seen.add(key);
    const ex = [
      s.role ?? "",
      s.comment,
      s.via ? `${s.via} を通して呼んでいる（実際に動くのは、それを実装したこれ）。` : "",
      s.choice ? `実装が ${s.choice} 通りある。` : "",
      ...s.db.map((d) => `テーブル: ${d.op} ${d.table}（${d.line} 行目）`),
      ...s.apis.map((a) => `サーバーを呼ぶ: \`${a.method} ${a.url}\`（${a.line} 行目）`),
      ...s.signals.map((x) => `${x.side === "send" ? "送る" : "受け取る"}: ${x.label}（${x.line} 行目）`),
    ].filter(Boolean);
    const layer = layerName(s.path);
    steps.push({ path: s.path, startLine: s.line, endLine: Math.min(s.endLine, s.line + 30), title: `${steps.length + 1}. ${s.name}${layer ? `（${layer}）` : ""}`, explanation: ex.join("\n\n") || "（説明のコメントは無い）" });
    s.children.forEach(walk);
  };
  walk(tree);
  return steps;
}

/** 関数の行の範囲に、変わった行（消えただけの所も）が入っているか */
export function stepChanged(s: { line: number; endLine: number }, d: { status: string; added: number[]; removed: { after: number }[] }): boolean {
  if (d.status === "added") return true;
  return d.added.some((l) => l >= s.line && l <= s.endLine) || d.removed.some((r) => r.after >= s.line && r.after < s.endLine);
}
