// 左の欄の「たどる」で、今のファイルから進める先を決める。
// - 種類: URL を登録・画面を登録（起動の流れ）・URL を呼ぶ（画面 → API）・使う（値として使うファイル）・
//   DI で渡る実装（使っている interface の実装。組み立て役が渡すので、import ではつながらない所を越える）・実装（interface → クラス）
// - at: 今のファイルの中で使っている行（import の行を除いた、名前が最初に出る行）。並びはこの順（呼ぶ順）
// - line: 行き先の定義の行（使っている名前を定義している行）。開いたらそこへ
// - 型だけ・道具は more に（たたむ）
import { outlineTs } from "../../shared/syntax/outline.ts";
import type { FeatureInfo, FileSummary, ReadersResult, WalkNext, WalkResult } from "../../shared/types.ts";

type Deps = {
  read: (p: string) => string | null;
  summary: (p: string, text: string) => FileSummary;
  starts: FeatureInfo[];
  readers: ReadersResult;
  impls: (p: string) => string[];
  has: (p: string) => boolean;
};

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function walkFrom(path: string, d: Deps): WalkResult {
  const text = d.read(path) ?? "";
  const lines = text.split("\n");
  const sum = d.summary(path, text);
  // import の行（使っている行を探すときに飛ばす）
  const importLine = new Set<number>();
  for (const r of sum.importLines ?? []) for (let n = r.from; n <= r.to; n++) importLine.add(n);
  /** 名前が最初に出る行（import の行とコメントだけの行は除く） */
  const firstUse = (names: string[]): number | undefined => {
    const res = names.filter(Boolean).map((n) => new RegExp(`(^|[^\\w$])${esc(n)}($|[^\\w$])`));
    if (!res.length) return undefined;
    for (let i = 0; i < lines.length; i++) {
      if (importLine.has(i + 1)) continue;
      const t = lines[i]!.trim();
      if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) continue;
      if (res.some((r) => r.test(lines[i]!))) return i + 1;
    }
    return undefined;
  };
  /** 行き先のファイルで、その名前を定義している行 */
  const defLine = (target: string, names: string[]): number | undefined => {
    const t = d.read(target);
    if (!t || !/\.[cm]?[jt]sx?$/.test(target)) return undefined;
    const decls = outlineTs(target, t).decls;
    for (const n of names) {
      const hit = decls.find((x) => x.name === n);
      if (hit) return hit.line;
    }
    return undefined;
  };
  /** そのクラスのファイルで、最初の export のクラス（DI の実装・実装へ進んだときに開く行） */
  const classLine = (target: string): number | undefined => {
    const t = d.read(target);
    if (!t) return undefined;
    const decls = outlineTs(target, t).decls;
    return (decls.find((x) => x.kind === "クラス" && x.exported) ?? decls.find((x) => x.kind === "クラス"))?.line;
  };

  const nexts: WalkNext[] = [];
  const more: WalkNext[] = [];
  const seen = new Set<string>();
  const add = (to: WalkNext[], n: WalkNext) => {
    const k = `${n.how}:${n.path}:${n.label}`;
    if (seen.has(k) || n.path === path || !d.has(n.path)) return;
    seen.add(k);
    to.push(n);
  };

  // 登録する URL・画面
  for (const f of d.starts)
    for (const m of f.start?.mounts ?? []) if (m.at === path) add(nexts, { path: m.file, how: m.screen ? "画面を登録" : "URL を登録", label: m.prefix || "/", at: m.line });
  for (const m of d.readers.mounts ?? []) if (m.at === path) add(nexts, { path: m.file, how: "URL を登録", label: m.prefix || "/", at: m.line });
  // 呼ぶ URL（画面 → API）。使っている行は、URL の段（/api/users → api.users・"/api/users"）が出る行
  for (const c of d.readers.calls[path] ?? []) {
    const segs = c.url.split("/").filter((s) => s && !s.startsWith(":"));
    const rpc = new RegExp(segs.map(esc).join("[\\]\\[\"'.\\w$]*?\\.?"));
    const i = lines.findIndex((l, n) => !importLine.has(n + 1) && (l.includes(c.url) || (segs.length > 0 && rpc.test(l))));
    for (const r of d.readers.routes.filter((x) => x.method === c.method && x.url === c.url && !nexts.some((n) => n.path === x.file)))
      add(nexts, { path: r.file, how: "URL を呼ぶ", label: `${c.method} ${c.url}`, line: r.line, ...(i >= 0 ? { at: i + 1 } : {}) });
  }
  // URL・画面で出したファイルは「使う」に重ねない
  const shown = new Set(nexts.map((n) => n.path));
  for (const u of sum.uses?.files ?? []) {
    if (shown.has(u.path)) continue;
    const names = [...new Set([...u.names, ...u.typeNames, ...(u.parts ?? [])])];
    const at = firstUse(names);
    const label = names.slice(0, 3).join("・");
    const line = defLine(u.path, names);
    // DI で渡る実装: 使っている interface（型だけでも）に実装があれば、そちらへも直に進める
    const impls = d.impls(u.path);
    if (impls.length && u.group !== "tool") {
      add(nexts, { path: u.path, how: "約束（interface）", label, ...(at ? { at } : {}), ...(line ? { line } : {}) });
      for (const p of impls) {
        const cl = classLine(p);
        add(nexts, { path: p, how: "DI で渡る実装", label: `${names[0] ?? ""} の実装`, ...(at ? { at } : {}), ...(cl ? { line: cl } : {}) });
      }
      continue;
    }
    add(u.group === "follow" ? nexts : more, {
      path: u.path,
      how: u.group === "follow" ? "使う" : u.group === "type" ? "型だけ使う" : "道具",
      label,
      ...(at ? { at } : {}),
      ...(line ? { line } : {}),
    });
  }
  // interface の実装（このファイルが interface のとき）
  for (const p of sum.impls) {
    const cl = classLine(p);
    add(nexts, { path: p, how: "実装", label: "", ...(cl ? { line: cl } : {}) });
  }
  // 呼ぶ順: 使っている行の順。行の分からないもの（実装など）は後ろ。同じ行なら元の並び（interface → その実装）
  const order = (xs: WalkNext[]) => xs.map((n, i) => ({ n, i })).sort((a, b) => (a.n.at ?? 1e9) - (b.n.at ?? 1e9) || a.i - b.i).map((x) => x.n);
  return { nexts: order(nexts), more: order(more) };
}
