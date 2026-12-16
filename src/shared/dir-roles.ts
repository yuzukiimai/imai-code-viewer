// 設計のページの「フォルダの役割」を、profile.json が無くても作る（文書の表が無いときの代わり）。
// - 直下のフォルダは全部出す（役割が分からなくても、あることは見せる）
// - 深いフォルダは、役割が始まる所だけ出す（置き場所（layers）が親と変わる所・パッケージ・よくある名前）
// - 同じ形でいくつも並ぶもの（features/〇〇/components など）は、〇〇 を * にして 1 行にまとめる
import type { CompiledLayout } from "./layout.ts";

export type DirRow = { path: string; cells: string[] };

/** パッケージの印になるファイル */
const PKG_FILE = /^(package\.json|go\.mod|pyproject\.toml|Cargo\.toml)$/;

/** フォルダの名前でわかる役割（置き場所に無いもの） */
const NAMES: [RegExp, string][] = [
  [/^docker$/, "コンテナ（Docker）の設定。Dockerfile などを置く。"],
  [/^(tools|tooling)$/, "開発・運用で使う道具（小さなプログラム）。アプリの本体ではない。"],
  [/^features$/, "機能ごとに分けたフォルダ。中のフォルダ 1 つが 1 つの機能。"],
  [/(^|[-_])plugins?$/, "道具の働きを足す、追加の部品（プラグイン）。"],
  [/^assets$/, "画像などの素材。"],
  [/^(types|@types)$/, "型の定義を集めた所。"],
  [/^(config|configs)$/, "設定を集めた所。"],
  [/^(i18n|locales?)$/, "画面の文言の、言語ごとの訳。"],
  [/^(stores?|state)$/, "画面の状態（データ）を持つ所。"],
  [/^(seeds?|seeders?)$/, "DB に入れる、はじめのデータ。"],
];

/** パッケージのフォルダの名前でわかる側 */
const PKG_SIDES: [RegExp, string][] = [
  [/^(api|server|backend|back)$/, "サーバー（API）の側のパッケージ。"],
  [/^(web|frontend|front|client|ui|app)$/, "画面の側のパッケージ。"],
  [/^(common|shared|core|lib|libs)$/, "いくつかのパッケージから使う、共通のパッケージ。"],
];

const hidden = (d: string) => d.split("/").some((x) => x.startsWith(".") || x === "node_modules");

export function autoDirRoles(files: string[], layout: CompiledLayout): DirRow[] {
  const dirs = new Set<string>();
  const pkgs = new Set<string>();
  for (const f of files) {
    const p = f.split("/");
    for (let i = 1; i < p.length; i++) dirs.add(p.slice(0, i).join("/"));
    if (p.length > 1 && PKG_FILE.test(p[p.length - 1]!)) pkgs.add(p.slice(0, -1).join("/"));
  }
  // パッケージを 2 つ以上、すぐ下に持つフォルダ（モノレポの置き場所）
  const holders = new Set<string>();
  const kids = new Map<string, number>();
  for (const p of pkgs) {
    if (!p.includes("/")) continue;
    const par = p.slice(0, p.lastIndexOf("/"));
    kids.set(par, (kids.get(par) ?? 0) + 1);
  }
  for (const [d, n] of kids) if (n >= 2) holders.add(d);

  const memo = new Map<string, ReturnType<typeof layerAt>>();
  const at = (d: string) => {
    if (!memo.has(d)) memo.set(d, layerAt(d, files, layout));
    return memo.get(d)!;
  };
  const rows: DirRow[] = [];
  for (const d of [...dirs].sort()) {
    if (hidden(d)) continue;
    const name = d.slice(d.lastIndexOf("/") + 1);
    const par = d.includes("/") ? d.slice(0, d.lastIndexOf("/")) : "";
    const parts: string[] = [];
    const l = at(d);
    // 置き場所は、親と変わる所（役割が始まる所）だけ
    if (l && (!par || at(par)?.name !== l.name)) parts.push(`${l.name}。${l.desc}`);
    if (holders.has(d)) parts.push("いくつかのパッケージ（アプリや部品の単位）を置く所。1 つのリポジトリに、画面・サーバーなどをまとめて入れている（モノレポ）。");
    if (pkgs.has(d)) parts.push(PKG_SIDES.find(([re]) => re.test(name))?.[1] ?? "パッケージ（アプリや部品の単位）。使うライブラリと動かすコマンドは、中の package.json などにある。");
    if (!l) {
      const hit = NAMES.find(([re]) => re.test(name));
      if (hit) parts.push(hit[1]);
    }
    if (parts.length) rows.push({ path: `${d}/`, cells: [parts.join(" ")] });
    else if (!par) rows.push({ path: `${d}/`, cells: ["（名前からは分からない。中の README を読むか、質問する）"] });
  }
  return collapse(rows);
}

/**
 * フォルダの置き場所。フォルダの名前で決まらないものは中のファイルで決める（routes/ の中が .tsx なら画面の routes）。
 * 中のファイルで決めるのは、フォルダの名前で当たった層と同じく層の呼び名（arch）があるものだけ
 */
function layerAt(d: string, files: string[], layout: CompiledLayout) {
  const l = layout.layerOf(`${d}/x`);
  if (!l?.arch) return l;
  const n = new Map<string, { l: NonNullable<typeof l>; c: number }>();
  for (const f of files) {
    if (!f.startsWith(`${d}/`)) continue;
    const x = layout.layerOf(f);
    if (!x?.arch) continue;
    const v = n.get(x.name) ?? { l: x, c: 0 };
    v.c++;
    n.set(x.name, v);
  }
  const top = [...n.values()].sort((a, b) => b.c - a.c)[0];
  return top && top.l.name !== l.name && top.c > (n.get(l.name)?.c ?? 0) ? top.l : l;
}

/** 親の 1 つ上だけ違う同じ形の行（a/features/x/components/・a/features/y/components/）が 3 つ以上なら、* で 1 行にまとめる */
function collapse(rows: DirRow[]): DirRow[] {
  const keyOf = (r: DirRow) => {
    const p = r.path.replace(/\/$/, "").split("/");
    return p.length < 3 ? "" : `${[...p.slice(0, -2), "*", p[p.length - 1]].join("/")}/\u0000${r.cells.join("|")}`;
  };
  const count = new Map<string, number>();
  for (const r of rows) {
    const k = keyOf(r);
    if (k) count.set(k, (count.get(k) ?? 0) + 1);
  }
  const out: DirRow[] = [];
  const done = new Set<string>();
  for (const r of rows) {
    const k = keyOf(r);
    const n = k ? (count.get(k) ?? 0) : 0;
    if (n < 3) out.push(r);
    else if (!done.has(k)) {
      done.add(k);
      out.push({ path: k.split("\u0000")[0]!, cells: r.cells.map((c, i) => (i === 0 ? `${c}（${n} か所）` : c)) });
    }
  }
  return out;
}

/** 行のパスに入るファイルか（* は 1 段の任意の名前） */
export function underDir(path: string, f: string): boolean {
  if (!path.includes("*")) return path.endsWith("/") ? f.startsWith(path) : f === path || f.startsWith(`${path}/`);
  const re = new RegExp(`^${path.replace(/\/$/, "").split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]+")}/`);
  return re.test(f);
}
