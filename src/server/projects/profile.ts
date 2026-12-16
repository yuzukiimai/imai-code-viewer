// プロジェクトごとの設定（プロファイル）。見るフォルダには置かず、保存データの場所に置く。
//   <dataHome>/projects/<id>/profile.json
// 使う所:
// - description・promptAppend: Claude への指示に足す
// - glossary: 用語集に、はじめから載せる言葉
// - languageServers: 定義へ移動などに使う言語サーバー（TS・JS 以外の言語を足す）
// - host: PR・MR を読むホスト（github か gitlab）。remote の URL で分からないとき（社内の GitLab など）に書く
// - importAliases: import の別名（{ "@/": "app/web/src/" }）。tsconfig の paths で分からないときに書く
// - layers・fileRules・packages: 置き場所（層）・ファイルの名前の説明・パスを短く見せる（shared/layout.ts）
// - testPairs: 本体とテストの対（名前が対になるもの以外。{ "src": "^app/api/src/routes/([^/]+)/", "test": "app/api/tests/$1.test.ts" }）
// - docs.rules: 関係する文書の決まり（このパスのファイルには、この文書）
// 層の名前・入口のフォルダなどは、要る機能を作るときにここに足す。
import { join } from "node:path";
import type { GlossaryEntry, HostKind } from "../../shared/types.ts";
import type { Layout, LayerColor } from "../../shared/layout.ts";
import { readJsonFile } from "../store/json-file.ts";

import type { MapDiagram, MapGuide, MapPiece, MapSection, PrimerCategory, PrimerItem, ProfileTour } from "../../shared/types.ts";

export type Profile = {
  /** このプロジェクトが何をするものか。Claude への指示に足す */
  description?: string;
  /** Claude への指示に足す文（業務の言葉の説明など） */
  promptAppend?: string;
  /** 用語集に、はじめから載せる言葉 */
  glossary?: Pick<GlossaryEntry, "term" | "aliases" | "desc">[];
  /** 言語サーバー。例: { "name": "Go", "extensions": [".go"], "command": "gopls" } */
  languageServers?: LanguageServerConfig[];
  /** PR・MR を読むホスト。無ければ remote の URL で決める */
  host?: HostKind;
  /** import の別名 → フォルダ。例: { "@/": "app/web/src/" } */
  importAliases?: Record<string, string>;
  /** 置き場所（層）。パスに合う最初のもの */
  layers?: Layout["layers"];
  /** ファイルの名前で決まる説明 */
  fileRules?: Layout["fileRules"];
  /** パスを短く見せる（app/api/src → api） */
  packages?: Layout["packages"];
  /** 本体とテストの対。src の正規表現に合えば、test（$1 などで置き換える）がテスト */
  testPairs?: { src: string; test: string }[];
  /** 機能の決まり。group の正規表現に合うファイルを、かっこの中の名前ごとにまとめて入口にし、import をたどって集める */
  features?: FeatureRule[];
  /** 入口（URL を受けるファイル・ワーカーなど）。起動の入口は設定なしで探す */
  entries?: { kind: string; label: string; pattern: string }[];
  /** データの流れ（送る側・受け取る側の書き方）。本体のよくある書き方に足す（kind が同じなら置き換え） */
  signals?: SignalRule[];
  /** 設計のページ（フォルダの役割の文書・章） */
  map?: MapGuide;
  tours?: ProfileTour[];
  /** ツアーを作る欄の下に出す、テーマの例（押すと欄に入る） */
  tourIdeas?: string[];
  /** 前提知識。examples は本体の項目（id）に足す「このリポジトリでは」の例、categories は足す分野（id が同じなら項目を足す） */
  primer?: { examples: Record<string, { label: string; path: string; find?: string }[]>; categories: PrimerCategory[] };
  /** 読み手（URL・テーブル・画面の読み方）。無ければ探す */
  readers?: Readers;
  /** 組み立て役（入れるが、その先はたどらない。container.ts など） */
  assembly?: string[];
  /** 関係する文書の決まり */
  docs?: { rules: { pattern: string; doc: string; why: string }[] };
};

export type FeatureRule = {
  kind: string;
  label: string;
  group: string;
  /** down: 入口から使うものへ（既定）。up: 使う側へ */
  traverse?: "down" | "up";
  /** たどってよいファイル（正規表現）。無ければ、テスト以外のコードすべて */
  within?: string;
  /** 入れるが、その先はたどらないファイル */
  stop?: string;
  desc?: string;
};

export type { MapGuide };

export type SignalRule = {
  kind: string;
  label: string;
  /** 送る・受け取る書き方（正規表現。かっこの中が名前。定数なら値に直す） */
  send?: string;
  receive?: string;
  /** 読むファイル（正規表現） */
  files?: string;
  /** 送る・受け取るファイルから使う側へさかのぼり、これに合うファイルを送る側・受け取る側にする（正規表現） */
  upTo?: string;
  /** さかのぼるときに通らないファイル（正規表現。多くの repository をまとめるファイルなど）。assembly も通らない */
  stop?: string;
};

export type Readers = {
  /** URL の一覧。use: "hono" | "express"、files: 読むファイル（正規表現。無ければ hono・express を import しているファイル） */
  routes?: { use?: string; files?: string };
  /** テーブル。use: "drizzle" | "prisma"、files: テーブルの定義のファイル（正規表現） */
  tables?: { use?: string; files?: string };
  /** 画面。use: "tanstack" | "next-app" | "next-pages"、dir: ルートのフォルダ */
  screens?: { use?: string; dir?: string };
  /** 画面から API を呼ぶ書き方の、クライアントの変数名（Hono の RPC: apiClient.users.$get） */
  client?: string;
};

export type LanguageServerConfig = { name: string; extensions: string[]; command: string; args?: string[]; languageId?: string };

export const profilePath = (projectDataDir: string) => join(projectDataDir, "profile.json");

export function loadProfile(projectDataDir: string): Profile {
  return parseProfile(readJsonFile<Record<string, unknown>>(profilePath(projectDataDir), {}));
}

/** profile.json の中身（JSON）を、形を確かめて読む。合わないものは捨てる */
export function parseProfile(raw: unknown): Profile {
  const p = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  const glossary = Array.isArray(p.glossary)
    ? p.glossary
        .filter((g): g is Record<string, unknown> => !!g && typeof g === "object")
        .map((g) => ({
          term: String(g.term ?? "").trim(),
          aliases: Array.isArray(g.aliases) ? g.aliases.map(String).filter(Boolean) : [],
          desc: String(g.desc ?? "").trim(),
        }))
        .filter((g) => g.term && g.desc)
    : undefined;
  const languageServers = Array.isArray(p.languageServers)
    ? p.languageServers
        .filter((s): s is Record<string, unknown> => !!s && typeof s === "object")
        .map((s) => ({
          name: String(s.name ?? s.command ?? ""),
          extensions: Array.isArray(s.extensions) ? s.extensions.map((e) => String(e).toLowerCase()).map((e) => (e.startsWith(".") ? e : `.${e}`)) : [],
          command: String(s.command ?? ""),
          args: Array.isArray(s.args) ? s.args.map(String) : [],
          languageId: str(s.languageId),
        }))
        .filter((s) => s.command && s.extensions.length)
    : undefined;
  const host = p.host === "github" || p.host === "gitlab" ? p.host : undefined;
  const importAliases =
    p.importAliases && typeof p.importAliases === "object" && !Array.isArray(p.importAliases)
      ? Object.fromEntries(Object.entries(p.importAliases as Record<string, unknown>).filter(([, v]) => typeof v === "string").map(([k, v]) => [k, String(v)]))
      : undefined;
  const objs = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const layers = objs(p.layers)
    .map((x) => ({ pattern: s(x.pattern), name: s(x.name), desc: s(x.desc), color: (s(x.color) || undefined) as LayerColor | undefined, ...(s(x.arch) ? { arch: s(x.arch) } : {}) }))
    .filter((x) => x.pattern && x.name);
  const fileRules = objs(p.fileRules).map((x) => ({ pattern: s(x.pattern), desc: s(x.desc) })).filter((x) => x.pattern && x.desc);
  const packages = objs(p.packages).map((x) => ({ name: s(x.name), root: s(x.root) })).filter((x) => x.name && x.root);
  const testPairs = objs(p.testPairs).map((x) => ({ src: s(x.src), test: s(x.test) })).filter((x) => x.src && x.test);
  const docRules = objs((p.docs as Record<string, unknown> | undefined)?.rules)
    .map((x) => ({ pattern: s(x.pattern), doc: s(x.doc), why: s(x.why) }))
    .filter((x) => x.pattern && x.doc);
  const features = objs(p.features)
    .map((x) => ({
      kind: s(x.kind),
      label: s(x.label) || s(x.kind),
      group: s(x.group),
      traverse: x.traverse === "up" ? ("up" as const) : ("down" as const),
      within: s(x.within) || undefined,
      stop: s(x.stop) || undefined,
      desc: s(x.desc) || undefined,
    }))
    .filter((x) => x.kind && x.group);
  const entries = objs(p.entries)
    .map((x) => ({ kind: s(x.kind), label: s(x.label) || s(x.kind), pattern: s(x.pattern) }))
    .filter((x) => x.kind && x.pattern);
  const rd = (p.readers && typeof p.readers === "object" ? p.readers : {}) as Record<string, Record<string, unknown> | string | undefined>;
  const part = (v: unknown) => (v && typeof v === "object" ? { use: s((v as Record<string, unknown>).use) || undefined, files: s((v as Record<string, unknown>).files) || undefined, dir: s((v as Record<string, unknown>).dir) || undefined } : undefined);
  const readers: Readers = { routes: part(rd.routes), tables: part(rd.tables), screens: part(rd.screens), client: s(rd.client) || undefined };
  const signals: SignalRule[] = objs(p.signals)
    .map((x) => ({ kind: s(x.kind), label: s(x.label) || s(x.kind), send: s(x.send) || undefined, receive: s(x.receive) || undefined, files: s(x.files) || undefined, upTo: s(x.upTo) || undefined, stop: s(x.stop) || undefined }))
    .filter((x) => x.kind && (x.send || x.receive));
  const mp = (p.map && typeof p.map === "object" ? p.map : {}) as Record<string, unknown>;
  const piece = (x: Record<string, unknown>): MapPiece => ({ path: s(x.path), find: s(x.find), block: (["{", "(", "["].includes(s(x.block)) ? s(x.block) : undefined) as MapPiece["block"], lines: typeof x.lines === "number" ? x.lines : undefined });
  const map: MapGuide = {
    baseRef: s(mp.baseRef) || undefined,
    dirsDoc: s(mp.dirsDoc) || undefined,
    intro: s(mp.intro) || undefined,
    sections: objs(mp.sections)
      .map((x): MapSection => ({
        title: s(x.title),
        one: s(x.one) || undefined,
        like: s(x.like) || undefined,
        body: s(x.body) || undefined,
        without: s(x.without) || undefined,
        rules: s(x.rules) || undefined,
        mistakes: s(x.mistakes) || undefined,
        examples: objs(x.examples).map((e) => ({ label: s(e.label), pieces: objs(e.pieces).map(piece).filter((pc) => pc.path && pc.find) })).filter((e) => e.pieces.length),
        images: objs(x.images).map((i) => ({ path: s(i.path), caption: s(i.caption) || undefined })).filter((i) => i.path),
        links: objs(x.links).map((l) => ({ path: s(l.path), find: s(l.find) || undefined, label: s(l.label) || s(l.path) })).filter((l) => l.path),
      }))
      .filter((x) => x.title),
    diagram: diagramOf(mp.diagram),
  };
  const pr = (p.primer && typeof p.primer === "object" ? p.primer : {}) as Record<string, unknown>;
  const ex = (v: unknown) => objs(v).map((e) => ({ label: s(e.label) || s(e.path), path: s(e.path), find: s(e.find) || undefined })).filter((e) => e.path);
  const strs = (v: unknown) => (Array.isArray(v) ? v.map(String).filter(Boolean) : undefined);
  const primer = {
    examples: Object.fromEntries(Object.entries((pr.examples && typeof pr.examples === "object" ? pr.examples : {}) as Record<string, unknown>).map(([k, v]) => [k, ex(v)])),
    categories: objs(pr.categories)
      .map(
        (c): PrimerCategory => ({
          id: s(c.id),
          title: s(c.title),
          lead: s(c.lead),
          items: objs(c.items)
            .map((it): PrimerItem => ({ id: s(it.id), term: s(it.term), en: s(it.en), one: s(it.one), body: s(it.body), code: s(it.code) || undefined, like: s(it.like) || undefined, see: strs(it.see), keys: strs(it.keys), repo: ex(it.repo) }))
            // term が無いものは、本体の同じ id の項目の書き換えに使う（primer.ts）
            .filter((it) => it.id && (it.term || it.one || it.body || it.code || it.like || it.repo?.length)),
        }),
      )
      .filter((c) => c.id && c.items.length),
  };
  // ツアー。手順は links（{ path, find, label }）か、手順に直接 path・find を書く
  const link = (l: Record<string, unknown>) => ({ path: s(l.path), find: s(l.find) || undefined, label: s(l.label) || s(l.path) });
  const tours: ProfileTour[] = objs(p.tours)
    .map((t) => ({
      title: s(t.title),
      desc: s(t.desc) || undefined,
      overview: s(t.overview) || undefined,
      steps: objs(t.steps)
        .map((st) => ({
          title: s(st.title),
          desc: s(st.desc),
          links: (st.path ? [link(st)] : objs(st.links).map(link)).filter((l) => l.path),
          open: typeof st.open === "number" ? st.open : undefined,
        }))
        .filter((st) => st.title && st.links.length),
    }))
    .filter((t) => t.title && t.steps.length);
  const assembly = Array.isArray(p.assembly) ? p.assembly.filter((x): x is string => typeof x === "string") : [];
  return {
    description: str(p.description),
    promptAppend: str(p.promptAppend),
    tourIdeas: Array.isArray(p.tourIdeas) ? p.tourIdeas.filter((x): x is string => typeof x === "string" && !!x.trim()).slice(0, 10) : undefined,
    glossary,
    languageServers,
    host,
    importAliases,
    layers,
    fileRules,
    packages,
    testPairs,
    features,
    entries,
    readers,
    signals,
    map,
    tours,
    primer,
    assembly,
    docs: { rules: docRules },
  };
}

/** 地図の層の図（map.diagram） */
function diagramOf(v: unknown): MapDiagram | undefined {
  const d = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const objs = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((y): y is Record<string, unknown> => !!y && typeof y === "object") : []);
  const s = (x: unknown) => (typeof x === "string" ? x : "");
  const columns = objs(d.columns)
    .map((c) => ({
      title: s(c.title),
      note: s(c.note) || undefined,
      rows: objs(c.rows)
        .map((r) =>
          s(r.arrow)
            ? { arrow: s(r.arrow) }
            : { boxes: objs(r.boxes).map((b) => ({ name: s(b.name), desc: s(b.desc) || undefined, path: s(b.path) || undefined, core: b.core === true || undefined })).filter((b) => b.name) },
        )
        .filter((r) => "arrow" in r || r.boxes.length),
    }))
    .filter((c) => c.rows.length);
  return columns.length ? { columns, note: s(d.note) || undefined } : undefined;
}
