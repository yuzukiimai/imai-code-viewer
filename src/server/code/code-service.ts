// コードのつながり（誰が誰を import しているか）と、ファイルの帯に出す「このファイルは何か」。
// - つながりは、JS・TS のファイルの文字を正規表現で読んで作る（import・export … from・import()・require()・new URL(…, import.meta.url)）
//   型の解析はしない。文字で見分けるだけなので、外れることがある
// - 一度読んだファイルは覚えておき、ファイルが変わったら（filesChanged）そのファイルだけ読み直す
// - 「このファイルは何か」は shared/syntax/outline.ts（JS・TS）と plain-outline.ts（それ以外）で作る
import { walkFrom } from "./walk.ts";
import { START_SEC } from "../../shared/feature-map.ts";
import type { FeatureInfo, Handoff, FileSummary, UsedFile, UsedLib, WalkResult } from "../../shared/types.ts";
import { compileLayout } from "../../shared/layout.ts";
import { isJsLike, outlineTs } from "../../shared/syntax/outline.ts";
import { outlinePlain } from "../../shared/syntax/plain-outline.ts";
import type { FileSource } from "../files/file-source.ts";
import type { FeatureRule, Profile } from "../projects/profile.ts";
import { libDesc } from "./libs.ts";
import { entryPaths, findEntries } from "./entries.ts";
import type { EntryInfo, EntryPaths, ReadersResult } from "../../shared/types.ts";
import { readAll } from "./readers.ts";
import { importedNames } from "./import-names.ts";
import { readSignals } from "./signals.ts";
import type { MapData, SignalInfo } from "../../shared/types.ts";
import { createResolver, libName, type Resolver } from "./resolve.ts";

/** つながりを読むファイル（.vue などの中の script も、同じ書き方なので読む） */
const SCAN_EXT = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/i;
/** これより大きいファイルは、つながりを読まない（生成したファイルなど） */
const MAX_SCAN = 512 * 1024;
/** 使われている所の数の上限（多すぎると帯が長くなる） */
const MAX_USED_BY = 40;
/** 道具（lib・utils など）のフォルダ。ライブラリと同じように扱う */
const TOOL_DIR = /(^|\/)(lib|libs|utils?|helpers?)\//;
/** テストのファイル */
export const isTestFile = (p: string) => /\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)(__tests__|tests?|testing)\//.test(p);

type Edge = { spec: string; typeOnly: boolean };
type Scan = { edges: Edge[]; implements: { name: string; spec: string }[]; behavior: Set<string> };

export type Graph = {
  imports: Map<string, Map<string, boolean>>; // from → (to → 型だけか)
  importers: Map<string, Set<string>>;
  impls: Map<string, Set<string>>; // interface のファイル → 実装したクラスのファイル
  ifaceOf: Map<string, Set<string>>;
};

const IMPORT_RE = /(?:^|[\n;])\s*(import|export)\s+(type\s+)?([^'"`;()=]*?\bfrom\s*)?["']([^"'\n]+)["']/g;
const CALL_RE = /\b(?:import|require)\s*\(\s*["']([^"'\n]+)["']\s*\)|new\s+URL\(\s*["'](\.{1,2}\/[^"'\n]+)["']\s*,\s*import\.meta\.url\s*\)/g;

/** ファイルの文字から、import の書き方を集める */
export function scanImports(text: string): Scan {
  const edges: Edge[] = [];
  for (const m of text.matchAll(IMPORT_RE)) {
    const [, word, type, head, spec] = m;
    // export … の後に from が無いもの（export const x = "a" など）は、ここには来ない。import "./x" は来る
    if (word === "export" && !head) continue;
    const named = head?.match(/\{([^}]*)\}/)?.[1]?.split(",").map((x) => x.trim()).filter(Boolean);
    const onlyBraces = head ? /^\s*\{[^}]*\}\s*from\s*$/.test(head) : false;
    const typeOnly = !!type || (onlyBraces && !!named?.length && named.every((x) => /^type\s/.test(x)));
    edges.push({ spec: spec!, typeOnly });
  }
  for (const m of text.matchAll(CALL_RE)) edges.push({ spec: (m[1] ?? m[2])!, typeOnly: false });
  // class X implements IFoo, IBar { の IFoo が、どの import から来たか
  const implementsList: Scan["implements"] = [];
  for (const m of text.matchAll(/\bclass\s+\w+[^{]*?\bimplements\s+([^{]+)\{/g)) {
    for (const name of m[1]!.split(",").map((x) => x.replace(/<.*$/s, "").trim()).filter((x) => /^[A-Za-z_$][\w$]*$/.test(x))) {
      const im = text.match(new RegExp(`import\\s+(?:type\\s+)?\\{[^}]*\\b${name.replace(/\$/g, "\\$")}\\b[^}]*\\}\\s*from\\s*["']([^"']+)["']`));
      if (im) implementsList.push({ name, spec: im[1]! });
    }
  }
  // 仕事をする部品の形の名前（クラス、メソッドを持つ interface）。型だけの import でも、受け取ってメソッドを呼ぶので追う価値がある
  const behavior = new Set<string>();
  for (const m of text.matchAll(/(?:^|\n)\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/g)) behavior.add(m[1]!);
  for (const m of text.matchAll(/(?:^|\n)\s*(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)[^{]*\{([^}]*)\}/g)) {
    // name(…): や name: (…) => の形があれば、メソッドを持つ
    if (/^\s*(?:readonly\s+)?[A-Za-z_$][\w$]*\??\s*(?:<[^>]*>)?\s*\(|^\s*(?:readonly\s+)?[A-Za-z_$][\w$]*\??\s*:\s*\([^)]*\)\s*=>/m.test(m[2]!)) behavior.add(m[1]!);
  }
  return { edges, implements: implementsList, behavior };
}

export type CodeService = ReturnType<typeof createCodeService>;

export function createCodeService({ files, profile }: { files: FileSource; profile: () => Profile }) {
  const scans = new Map<string, Scan | null>();
  let resolver: Resolver | null = null;
  let graph: Graph | null = null;
  let featureCache: { key: string; list: FeatureInfo[] } | null = null;
  let apiFeatureCache: { key: string; list: FeatureInfo[] } | null = null;
  let entryCache: { key: string; map: Map<string, EntryInfo> } | null = null;
  let readersCache: { key: string; res: ReadersResult } | null = null;
  let signalCache: { key: string; list: SignalInfo[] } | null = null;

  const read = (p: string): string | null => {
    const r = files.read(p);
    return "text" in r ? r.text : null;
  };
  const getResolver = (): Resolver => (resolver ??= createResolver(files.list(), read, profile().importAliases ?? {}));
  const scanOf = (p: string): Scan | null => {
    if (scans.has(p)) return scans.get(p)!;
    const t = read(p);
    const s = t !== null && t.length <= MAX_SCAN ? scanImports(t) : null;
    scans.set(p, s);
    return s;
  };

  function buildGraph(): Graph {
    const g: Graph = { imports: new Map(), importers: new Map(), impls: new Map(), ifaceOf: new Map() };
    const r = getResolver();
    const add = <T>(m: Map<string, Set<T>>, k: string, v: T) => (m.get(k) ?? m.set(k, new Set()).get(k)!).add(v);
    for (const f of files.list()) {
      if (!SCAN_EXT.test(f)) continue;
      const s = scanOf(f);
      if (!s) continue;
      const out = new Map<string, boolean>();
      for (const e of s.edges) {
        const to = r.resolve(f, e.spec);
        if (!to || to === f) continue;
        // 同じファイルを値としても import していれば、型だけではない
        out.set(to, (out.get(to) ?? true) && e.typeOnly);
        add(g.importers, to, f);
      }
      if (out.size) g.imports.set(f, out);
      for (const im of s.implements) {
        const to = r.resolve(f, im.spec);
        if (!to) continue;
        add(g.impls, to, f);
        add(g.ifaceOf, f, to);
      }
    }
    return g;
  }
  const getGraph = () => (graph ??= buildGraph());
  const getReaders = (): ReadersResult => {
    const pr = profile();
    const key = JSON.stringify(pr.readers ?? {});
    if (readersCache?.key !== key) readersCache = { key, res: readAll({ list: files.list(), read, resolver: getResolver(), readers: pr.readers ?? {} }) };
    return readersCache.res;
  };
  const getEntries = () => {
    const pr = profile();
    const key = JSON.stringify([pr.entries ?? [], pr.readers ?? {}]);
    if (entryCache?.key !== key) {
      const map = findEntries({ list: files.list(), read, profile: pr });
      // 読み手で見つけた、URL を受けるファイルと画面も入口にする
      const rd = getReaders();
      for (const r of rd.routes) {
        let e = map.get(r.file);
        if (!e) map.set(r.file, (e = { path: r.file, kind: "api", kindLabel: "URL を受ける", hows: [] }));
        if (e.kind === "api") e.hows.push({ label: `${r.method} ${r.url}`, file: r.file, line: r.line });
      }
      for (const sc of rd.screens) if (!sc.layout && !map.has(sc.file)) map.set(sc.file, { path: sc.file, kind: "screen", kindLabel: "画面", hows: [{ label: `画面 ${sc.url}`, file: sc.file, line: 1 }] });
      entryCache = { key, map };
    }
    return entryCache.map;
  };
  /** profile の testPairs（本体のパス → テストのパス） */
  const pairRules = () =>
    (profile().testPairs ?? []).flatMap((p) => {
      try {
        const r = new RegExp(p.src);
        return [(f: string) => {
          const m = f.match(r);
          return m ? p.test.replace(/\$(\d)/g, (_, i) => m[Number(i)] ?? "") : null;
        }];
      } catch {
        return [];
      }
    });

  return {
    /** ファイルが変わった（ルートからのパス）。そのファイルの読みを捨て、つながりを作り直す */
    filesChanged(names: string[]) {
      for (const n of names) scans.delete(n);
      // ファイルが増えた・消えた、tsconfig・package.json が変わったかもしれないので、場所の直し方も作り直す
      resolver = null;
      graph = null;
      featureCache = null;
      apiFeatureCache = null;
      entryCache = null;
      readersCache = null;
      signalCache = null;
    },
    /** 機能の一覧（profile の features。無ければ features/・modules/ のフォルダごと） */
    features(): FeatureInfo[] {
      const pr = profile();
      const key = JSON.stringify([pr.features, pr.assembly, pr.layers, pr.testPairs, pr.readers]);
      if (featureCache?.key === key) return featureCache.list;
      const starts = startFeatures(getEntries(), getGraph(), pr, registrars(files.list(), getReaders()));
      const wiring = wiringOf(starts, getGraph());
      const c = featureCtx(files.list(), getGraph(), pr, pairRules(), read, wiring);
      const list = [
        ...starts,
        ...buildFeatures(files.list(), getGraph(), pr, pairRules(), read, wiring, getReaders()),
        ...readerFeatures(c, getReaders()),
      ];
      enrichFeatures(list, { rd: getReaders(), g: getGraph(), read, entries: getEntries(), layout: compileLayout({ layers: pr.layers ?? [], fileRules: pr.fileRules ?? [], packages: [] }) });
      featureCache = { key, list };
      return list;
    },
    /** 「たどる」で選べる、API・裏の処理の側の機能（API_FEATURE） */
    apiFeatures(): FeatureInfo[] {
      const pr = profile();
      const key = JSON.stringify([pr.assembly, pr.layers, pr.testPairs, pr.readers]);
      if (apiFeatureCache?.key === key) return apiFeatureCache.list;
      const starts = startFeatures(getEntries(), getGraph(), pr, registrars(files.list(), getReaders()));
      const wiring = wiringOf(starts, getGraph());
      const list = buildFeatures(files.list(), getGraph(), pr, pairRules(), read, wiring, getReaders(), [API_FEATURE]);
      apiFeatureCache = { key, list };
      return list;
    },
    /** 読み手で読んだ URL の一覧・テーブル・画面と、画面が呼ぶ URL */
    readers: getReaders,
    /** 地図のもと（機能に入っているファイルどうしのつながり・テーブルを使うファイル・起動の入口のコマンド） */
    mapData(): MapData {
      const g = getGraph();
      const inFeat = new Set(this.features().flatMap((f) => f.files).filter((f) => !isTestFile(f)));
      const edges: MapData["edges"] = [];
      for (const [a, tos] of g.imports) {
        if (!inFeat.has(a)) continue;
        for (const [b, typeOnly] of tos) if (inFeat.has(b)) edges.push([a, b, typeOnly ? "type" : "import"]);
      }
      for (const [iface, impls] of g.impls) if (inFeat.has(iface)) for (const b of impls) if (inFeat.has(b)) edges.push([iface, b, "impl"]);
      return {
        edges,
        tableUses: tableUsers(getReaders(), g, read).flatMap(([t, users]) => users.map((u): [string, string, string[]] => [u, t.name, tableOpsOf(read(u) ?? "", t.var)])),
        starts: [...getEntries().values()].filter((e) => e.kind === "start").map((e) => ({ path: e.path, hows: e.hows })),
      };
    },
    /** データの流れ（同じ名前で結ばれた送る側と受け取る側） */
    signals(): SignalInfo[] {
      const pr = profile();
      const key = JSON.stringify(pr.signals ?? []);
      if (signalCache?.key !== key) signalCache = { key, list: readSignals({ list: files.list(), read, graph: getGraph(), profile: pr }) };
      return signalCache.list;
    },
    /** 入口の一覧（起動の入口と、profile の entries） */
    entries: () => [...getEntries().values()],
    /** 入口から、このファイルまでの道と、層のつながり */
    entryPaths(path: string): EntryPaths {
      return entryPaths({ list: files.list(), read, graph: getGraph(), resolver: getResolver(), profile: profile() }, getEntries(), path);
    },
    /** つながり（関係図・機能の地図で使う） */
    graph: getGraph,
    /** ファイルの帯に出す「このファイルは何か」 */
    /** 「たどる」: そのファイルから進める先（walk.ts） */
    walk(path: string): WalkResult {
      const g = getGraph();
      return walkFrom(path, {
        read,
        summary: (p, t) => this.summary(p, t),
        starts: this.features().filter((f) => f.kind === "start"),
        readers: getReaders(),
        impls: (p) => [...(g.impls.get(p) ?? [])].sort(),
        has: (p) => files.has(p),
      });
    },
    summary(path: string, text: string): FileSummary {
      const g = getGraph();
      /** 道具（lib・utils など）か。ただし AWS CDK の lib/（cdk.json と並ぶ lib/）はスタックの置き場所なので、道具にしない */
      const isToolPath = (p: string) => {
        const m = p.match(TOOL_DIR);
        if (!m) return false;
        const dir = p.slice(0, m.index! + m[1]!.length);
        return !(m[2] === "lib" && files.has(`${dir}cdk.json`));
      };
      const by = [...(g.importers.get(path) ?? [])].sort();
      const base = {
        path,
        usedBy: by.slice(0, MAX_USED_BY),
        moreUsedBy: Math.max(0, by.length - MAX_USED_BY),
        tests: testsOf(path, by, files.list(), pairRules()),
        testOf: isTestFile(path) ? sourcesOf(path, g, files.list(), pairRules()) : [],
        impls: [...(g.impls.get(path) ?? [])].sort(),
        ifaceOf: [...(g.ifaceOf.get(path) ?? [])].sort(),
      };
      if (!isJsLike(path)) {
        const o = outlinePlain(path, text);
        return { ...base, kind: "plain", comment: o.comment, commentLine: o.commentLine, commentOf: o.commentOf, lines: o.lines, outline: o.outline };
      }
      const o = outlineTs(path, text);
      const r = getResolver();
      // 使っているもの: ライブラリと、自分たちのファイルに分ける。自分たちのファイルは 3 つに仕分ける
      //   follow: 値として使っている（呼ぶ・new する など）。読みに行く価値がある
      //   type: 型としてしか使っていない
      //   tool: lib・utils などの道具（ライブラリと同じ扱い）
      const used = new Map<string, UsedFile & { values: boolean }>();
      const libs = new Map<string, UsedLib>();
      const lines: { from: number; to: number; file?: string; group?: UsedFile["group"] | "lib" }[] = [];
      for (const im of o.imports) {
        const to = r.resolve(path, im.spec);
        if (to) {
          const e = used.get(to) ?? { path: to, names: [], typeNames: [], group: "follow", line: im.line, values: false };
          e.names.push(...im.names);
          e.typeNames.push(...im.typeNames);
          // 名前の無い import（import "./x"）・export … from・import() は、中身が動く・中身へ進む入口なので値として扱う
          e.values ||= im.names.length ? im.typeNames.length < im.names.length : !im.typeOnly;
          used.set(to, e);
          lines.push({ from: im.line, to: im.endLine, file: to });
        } else {
          const n = libName(im.spec);
          const e = libs.get(n) ?? { name: n, desc: libDesc(n), names: [], line: im.line };
          e.names.push(...im.names);
          libs.set(n, e);
          lines.push({ from: im.line, to: im.endLine, group: "lib" });
        }
      }
      const uses: UsedFile[] = [];
      for (const { values, ...e } of used.values()) {
        let v = values;
        if (!v && e.typeNames.length) {
          const s = scanOf(e.path);
          const parts = [...new Set(e.typeNames)].filter((n) => s?.behavior.has(n));
          if (parts.length) {
            e.parts = parts;
            v = true;
          }
        }
        e.names = [...new Set(e.names)];
        e.typeNames = [...new Set(e.typeNames)];
        e.group = isToolPath(e.path) ? "tool" : v ? "follow" : "type";
        uses.push(e);
      }
      const groupOf = new Map(uses.map((u) => [u.path, u.group]));
      return {
        ...base,
        kind: "ts",
        comment: o.comment,
        commentLine: o.commentLine,
        commentOf: o.commentOf,
        lines: o.lines,
        main: o.main,
        decls: o.decls,
        moreDecls: o.moreDecls,
        uses: { files: uses, libs: [...libs.values()].map((l) => ({ ...l, names: [...new Set(l.names)] })) },
        importLines: lines.map((l) => ({ from: l.from, to: l.to, group: l.group ?? groupOf.get(l.file!) ?? "follow" })),
      };
    },
  };
}

export type PairRule = (f: string) => string | null;

/** profile に features が無いときの決まり: features/〇〇/・modules/〇〇/ のフォルダを 1 つの機能にする */
const DEFAULT_FEATURES: FeatureRule[] = [
  { kind: "feature", label: "機能（features/・modules/ のフォルダ）", group: "(?:^|/)(?:features|modules)/([^/]+)/", traverse: "down", desc: "フォルダの中のファイルから、使うもの（import の先）へたどって集める" },
];
/**
 * 「たどる」で選べる、API・裏の処理の側の機能（routes/x・services/x・workers/x などのフォルダごと。.ts・.js だけ）。
 * 共通のものまで入って大きくなるので、ツリーの「機能で絞る」には出さず、「たどる」の始め方にだけ使う
 */
const API_FEATURE: FeatureRule = {
  kind: "api",
  label: "API・裏の処理",
  group: "(?:^|/)(?:routes|controllers|handlers|services|usecases|use-cases|workers|jobs)/([^/]+)/(?=.*\\.[cm]?[jt]s$)",
  traverse: "down",
  desc: "フォルダの中のファイルから、使うもの（import の先）へたどって集める",
};
/** 画面のルーターが作る、画面の一覧のファイル（TanStack Router の routeTree.gen.ts） */
export const ROUTE_TREE = /(^|\/)routeTree\.gen\.ts$/;

/** URL・画面を登録するファイル（app.route(...) を書いたファイルと、画面の一覧のファイル）。起動の流れに入れ、その先の URL・画面へ線を引く */
function registrars(list: string[], rd: ReadersResult): Set<string> {
  return new Set([...(rd.mounts ?? []).map((m) => m.at), ...(rd.screens.length ? list.filter((f) => ROUTE_TREE.test(f) && !f.includes("node_modules/")) : [])]);
}

/**
 * 起動の入口の機能: 入口のファイルと、そこから値として使う組み立て役（profile の assembly）をたどったもの。
 * assembly が無ければ、入口が直に使うファイルまで（その先は、ほかの機能で見る）。
 * URL・画面を登録するファイル（registrars）も起動の流れに入れる。そこで流れが止まって見えないように、登録する URL・画面へ線を引く
 */
function startFeatures(entries: Map<string, EntryInfo>, g: Graph, pr: Profile, regs: Set<string> = new Set()): FeatureInfo[] {
  const assembly = (pr.assembly ?? []).map(tryRe).filter((r): r is RegExp => !!r);
  const out: FeatureInfo[] = [];
  for (const e of entries.values()) {
    if (e.kind !== "start") continue;
    const dist = new Map([[e.path, 0]]);
    const q = [e.path];
    while (q.length) {
      const f = q.shift()!;
      const d = dist.get(f)!;
      // 登録するファイルの先（各 URL・画面のファイル）は、その URL・画面の機能で見る
      if (d > 0 && !assembly.some((r) => r.test(f))) continue;
      if (d >= MAX_DEPTH) continue;
      for (const [n, typeOnly] of g.imports.get(f) ?? []) {
        if (typeOnly || dist.has(n) || isTestFile(n)) continue;
        if (assembly.length && !assembly.some((r) => r.test(n)) && d > 0) continue;
        dist.set(n, d + 1);
        q.push(n);
      }
    }
    const files = [...dist.keys()];
    out.push({
      id: `start:${e.path}`,
      kind: "start",
      kindLabel: "起動の入口",
      kindDesc: "package.json の scripts・Dockerfile・compose・シェル・new Worker から見つけた入口と、そこから直に使うファイル（profile の assembly に合うものは、その先も）",
      // 名前は入口のファイル（動かすコマンドは帯や地図に出る）
      name: e.path,
      files: files.sort(),
      // 入口と組み立て役（assembly）は「起動の流れ」、そこから使うものは「起動が使うもの」
      order: [...dist]
        .map(([path, d]) => ({ path, d, chain: d === 0 || regs.has(path) || assembly.some((r) => r.test(path)) }))
        .sort((a, b) => Number(b.chain) - Number(a.chain) || a.d - b.d || a.path.localeCompare(b.path))
        .map((o) => ({ path: o.path, sec: o.chain ? "起動の流れ（入口から組み立て役へ）" : "起動が使うもの" })),
    });
  }
  return out.sort((a, b) => b.files.length - a.files.length || a.id.localeCompare(b.id));
}

/**
 * 起動の入口が組み立てるファイル（app.ts・container.ts など）。機能はここを通って広がらないようにする（通ると、機能が全部に広がる）。
 * 起動の流れのファイル（入口・組み立て役・URL を登録するファイル）と、起動の入口が使うファイルのうち、たくさん（WIRING_FANOUT 個以上）import するもの
 */
const WIRING_FANOUT = 10;
function wiringOf(starts: FeatureInfo[], g: Graph): Set<string> {
  const out = new Set<string>();
  for (const f of starts) {
    for (const o of f.order) {
      const fan = [...(g.imports.get(o.path)?.values() ?? [])].filter((typeOnly) => !typeOnly).length;
      if (o.sec.startsWith("起動の流れ") || fan >= WIRING_FANOUT) out.add(o.path);
    }
  }
  return out;
}

/** 読む順の先頭の区切り（機能の入口のファイル） */
export { START_SEC };

/** たどる段の数の上限 */
const MAX_DEPTH = 9;

const tryRe = (p: string | undefined): RegExp | null => {
  if (!p) return null;
  try {
    return new RegExp(p);
  } catch {
    return null;
  }
};

/** 機能を集める。入口（group に合うファイル）から import（down）か使う側（up）へたどる */
type FeatureCtx = {
  read: (p: string) => string | null;
  g: Graph;
  layout: ReturnType<typeof compileLayout>;
  ownLayers: number;
  set: Set<string>;
  rules: PairRule[];
  assembly: RegExp[];
  /** そのファイルが入っているパッケージ（package.json のあるいちばん近いフォルダ） */
  pkgOf: (f: string) => string;
  /** 起動の入口が組み立てるファイル。機能はここを通らない（入口のファイルなら入れる） */
  wiring: Set<string>;
};

export function featureCtx(list: string[], g: Graph, pr: Profile, rules: PairRule[], read: (p: string) => string | null = () => null, wiring: Set<string> = new Set()): FeatureCtx {
  const pkgDirs = list.filter((f) => /(^|\/)package\.json$/.test(f) && !f.includes("node_modules/")).map((f) => (f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : "")).sort((a, b) => b.length - a.length);
  const pkgCache = new Map<string, string>();
  const pkgOf = (f: string) => {
    let v = pkgCache.get(f);
    if (v === undefined) pkgCache.set(f, (v = pkgDirs.find((d) => d === "" || f.startsWith(`${d}/`)) ?? ""));
    return v;
  };
  return {
    pkgOf,
    wiring,
    read,
    g,
    layout: compileLayout({ layers: pr.layers, fileRules: [], packages: [] }),
    ownLayers: pr.layers?.length ?? 0,
    set: new Set(list),
    rules,
    assembly: (pr.assembly ?? []).map(tryRe).filter((r): r is RegExp => !!r),
  };
}

/**
 * 入口のファイルから import（down）か使う側（up）へたどって、機能のファイルを集め、読む順を付ける。
 * ok: たどってよいファイル。stop: 入れるが先へはたどらないファイル（組み立て役も）。extra: 足すファイル（たどらない）。
 * follow: あとから足してたどるファイル（画面・機能が呼ぶ URL を受けるファイルなど。入口より遠い扱い）
 */
export function collectFeature(
  c: FeatureCtx,
  meta: Pick<FeatureInfo, "id" | "kind" | "kindLabel" | "kindDesc" | "name">,
  starts: string[],
  opt: { up: boolean; ok: (f: string) => boolean; stop?: (f: string) => boolean; extra?: string[]; follow?: string[] },
): FeatureInfo {
  const { g, up } = { g: c.g, up: opt.up };
  const isStop = (f: string) => !!opt.stop?.(f) || c.assembly.some((r) => r.test(f));
  const nextOf = (f: string): string[] =>
    up
      ? [...(g.importers.get(f) ?? []), ...(g.ifaceOf.get(f) ?? [])]
      : [
          // 型だけの import で、別のパッケージ（画面 → API など）へは行かない（画面と API は、呼ぶ URL でつなぐ）
          ...[...(g.imports.get(f) ?? [])].filter(([to, typeOnly]) => !typeOnly || c.pkgOf(to) === c.pkgOf(f)).map(([to]) => to),
          // interface の実装へも（型だけの import のときは広げない）
          ...[...(g.imports.get(f) ?? [])].filter(([, typeOnly]) => !typeOnly).flatMap(([to]) => [...(g.impls.get(to) ?? [])]),
          ...(g.impls.get(f) ?? []),
        ];
  const files = new Set(starts);
  const dist = new Map<string, number>();
  // 入口のうち、ほかの入口から使われていないものを本当の入口にする（距離 0）。テストは入口にしない（テストが本体を使うので、本体が入口でなくなる）
  const code0 = starts.filter((f) => SCAN_EXT.test(f));
  const codeStarts = code0.some((f) => !isTestFile(f)) ? code0.filter((f) => !isTestFile(f)) : code0;
  const roots = codeStarts.filter((x) => !codeStarts.some((y) => y !== x && nextOf(y).includes(x)));
  const queue: string[] = [];
  for (const f of roots.length ? roots : codeStarts) {
    dist.set(f, 0);
    queue.push(f);
  }
  // 呼ぶ URL を受けるファイル: 入口より遠い所から、たどり始める
  const follow = new Set((opt.follow ?? []).filter((f) => !dist.has(f.replace(/^\0/, ""))));
  const isFollow = (f: string) => follow.has(f) || follow.has(`\0${f}`);
  const FOLLOW_D = 10;
  const queue2: string[] = [];
  // 受けるファイルを先に、その service を 1 つ後に（apiSideOf が service に付ける印 "\0"）
  for (const f of follow) if (!f.startsWith("\0")) (files.add(f), dist.set(f, FOLLOW_D), queue2.push(f));
  for (const f0 of follow) {
    const f = f0.slice(1);
    if (f0.startsWith("\0") && !dist.has(f)) (files.add(f), dist.set(f, FOLLOW_D + 1), queue2.push(f));
  }
  while (queue.length || queue2.length) {
    const f = (queue.length ? queue : queue2).shift()!;
    const d = dist.get(f)!;
    if (d >= (d >= FOLLOW_D ? FOLLOW_D + MAX_DEPTH : MAX_DEPTH) || (d > 0 && isStop(f) && !isFollow(f))) continue;
    for (const n of nextOf(f)) {
      if (dist.has(n) || !(opt.ok(n) || starts.includes(n))) continue;
      // 起動の入口が組み立てるファイルは入れない（全部をつなぐ所なので、通ると機能が全部に広がる）
      if (c.wiring.has(n) && !starts.includes(n)) continue;
      files.add(n);
      dist.set(n, d + 1);
      (d >= FOLLOW_D ? queue2 : queue).push(n);
    }
  }
  for (const f of opt.extra ?? []) if (!files.has(f)) (files.add(f), dist.set(f, 50));
  // テスト（名前が対になるもの・profile の testPairs）を足す
  for (const f of [...files]) {
    if (isTestFile(f)) continue;
    for (const t of c.rules.map((r) => r(f))) if (t && c.set.has(t)) files.add(t);
    const m = f.match(/^(.*)\.([cm]?[jt]sx?)$/);
    if (m) for (const t of [`${m[1]}.test.${m[2]}`, `${m[1]}.spec.${m[2]}`]) if (c.set.has(t)) files.add(t);
  }
  // 読む順: 置き場所の順（profile の layers の順。up なら逆）→ 入口からの近さ。テストは最後に。
  // 組み立て役（assembly）は、どちらへたどっても本体の最後（全部をつなぐ所なので、中身を読んだ後に見る）
  const rank = (f: string) => {
    if (c.assembly.some((r) => r.test(f))) return c.ownLayers + 1;
    const r = c.layout.layerOf(f) ? c.layout.layerRank(f) : c.ownLayers + 0.5;
    return r < c.ownLayers && up ? c.ownLayers - r : r;
  };
  const main = [...files].filter((f) => !isTestFile(f));
  const tests = [...files].filter(isTestFile).sort();
  // 自分の側（入口からたどったもの）を先に、呼ぶ URL の側（follow からたどったもの）を後に。その中で置き場所の順
  const side = (f: string) => ((dist.get(f) ?? 0) >= FOLLOW_D && dist.get(f) !== 50 ? 1 : 0);
  main.sort((a, b) => side(a) - side(b) || rank(a) - rank(b) || (dist.get(a) ?? 99) - (dist.get(b) ?? 99) || a.localeCompare(b));
  return {
    ...meta,
    files: [...files].sort(),
    // 入口（距離 0）は「ここから読む」として先頭に
    order: [
      ...main.filter((f) => dist.get(f) === 0).map((f) => ({ path: f, sec: START_SEC })),
      ...main.filter((f) => dist.get(f) !== 0).map((f) => ({ path: f, sec: c.layout.layerOf(f)?.name ?? "そのほか" })), ...tests.map((f) => ({ path: f, sec: "実例（テスト。動き方を確かめている）" }))],
  };
}

/** 機能を集める。入口（group に合うファイル）から import（down）か使う側（up）へたどる */
function buildFeatures(list: string[], g: Graph, pr: Profile, rules: PairRule[], read: (p: string) => string | null = () => null, wiring: Set<string> = new Set(), rd?: ReadersResult, only?: FeatureRule[]): FeatureInfo[] {
  const c = featureCtx(list, g, pr, rules, read, wiring);
  const out: FeatureInfo[] = [];
  /** 機能ごとの、集め直すための材料 */
  const how = new Map<string, { starts: string[]; opt: Parameters<typeof collectFeature>[3] }>();
  const rules0 = only ?? (pr.features?.length ? pr.features : DEFAULT_FEATURES);
  // 名前の合う、ほかのパッケージのファイル（呼ぶ URL ではつながらない所。ワーカーが作る要約など）。名前の長い機能を優先する
  const named = namedOtherSide(
    list,
    c,
    rules0.flatMap((r) => {
      const re = tryRe(r.group);
      if (!re || r.traverse === "up") return [];
      return list.flatMap((f) => {
        const m = f.match(re);
        return m ? [{ name: [...m].slice(1).filter(Boolean).at(-1) ?? m[0], file: f }] : [];
      });
    }),
  );
  for (const rule of rules0) {
    const group = tryRe(rule.group);
    if (!group) continue;
    const within = tryRe(rule.within);
    const stop = tryRe(rule.stop);
    const up = rule.traverse === "up";
    const ok = (f: string) => SCAN_EXT.test(f) && !isTestFile(f) && (!within || within.test(f));
    // 名前ごとの入口
    const byName = new Map<string, string[]>();
    for (const f of list) {
      const m = f.match(group);
      if (!m) continue;
      const name = [...m].slice(1).filter(Boolean).at(-1) ?? m[0];
      (byName.get(name) ?? byName.set(name, []).get(name)!).push(f);
    }
    for (const [name, starts] of [...byName].sort((a, b) => a[0].localeCompare(b[0]))) {
      const kindDesc = rule.desc ?? (up ? "入口から、使う側へたどって集めた" : "入口から、使うもの（import の先）へたどって集めた");
      const opt: Parameters<typeof collectFeature>[3] = { up, ok, stop: (f: string) => !!stop?.test(f) };
      const id = `${rule.kind}:${name}`;
      let f0 = collectFeature(c, { id, kind: rule.kind, kindLabel: rule.label, kindDesc, name }, starts, opt);
      // 呼ぶ URL を受けるファイル（API の側）からも、たどる（画面 → API → service → domain → … と、縦につながるように）
      const api = rd && !up ? apiSideOf(f0.files, rd) : [];
      // 名前の合う、ほかのパッケージのファイルは、入れるだけ（その先へはたどらない。広がりすぎるため）
      const more = up ? [] : (named.get(name) ?? []).filter((f) => !f0.files.includes(f) && !api.includes(f));
      if (more.length) opt.extra = [...(opt.extra ?? []), ...more];
      if (api.length || more.length) {
        if (api.length) opt.follow = api;
        f0 = collectFeature(c, f0, starts, opt);
      }
      how.set(id, { starts, opt });
      out.push(f0);
    }
  }
  // 組み立て役がつなぐもの: 入れて、集め直す
  const hand = findHandoffs(out, how, c, list);
  return out.map((f) => {
    const hs = hand.filter((h) => h.feature === f.id);
    if (!hs.length) return f;
    const h = how.get(f.id)!;
    const again = collectFeature(c, f, [...h.starts, ...new Set(hs.map((x) => x.handoff.from))], h.opt);
    return { ...again, handoffs: hs.map((x) => x.handoff) };
  });
}

/**
 * 組み立て役（profile の assembly）が、どの機能にも入らないファイル（きっかけを受け取る service など）を、ある機能の入口のファイルにつないでいる所を探す。
 * 組み立て役の中で、そのファイルから import した名前を使う文（8 行まで）に、機能の入口から import した名前か、それで作った変数が出てくれば、つないでいるとみる。
 * 例: const w = startWorker(); new ReceiveTriggers(…).subscribe((t) => w.submit(t));
 * URL を持たず、組み立て役が直に動かす処理は、import をたどっても、どの機能にも入らないため
 */
export function findHandoffs(out: FeatureInfo[], how: Map<string, { starts: string[]; opt: { up: boolean } }>, c: FeatureCtx, list: string[]): { feature: string; handoff: Handoff }[] {
  if (!c.assembly.length) return [];
  const used = new Set(out.flatMap((f) => f.files));
  const isAsm = (f: string) => c.assembly.some((r) => r.test(f));
  const res: { feature: string; handoff: Handoff }[] = [];
  for (const a of list) {
    if (!isAsm(a) || !SCAN_EXT.test(a)) continue;
    const text = c.read(a);
    const targets = [...(c.g.imports.get(a)?.keys() ?? [])];
    if (!text || !targets.length) continue;
    // 名前 → import の先のファイル
    const fileOf = importedNames(text, targets);
    // import した名前で作った変数（const w = startWorker(…) / new X(…)）
    for (const m of text.matchAll(/\b(?:const|let|var)\s+([\w$]+)\s*=\s*(?:await\s+)?(?:new\s+)?([\w$]+)/g)) {
      const f = fileOf.get(m[2]!);
      if (f && !fileOf.has(m[1]!)) fileOf.set(m[1]!, f);
    }
    const lines = text.split("\n");
    const orphans = [...new Set(fileOf.values())].filter((f) => !used.has(f) && SCAN_EXT.test(f) && !isTestFile(f) && !isAsm(f));
    for (const o of orphans) {
      const names = [...fileOf].filter(([, f]) => f === o).map(([n]) => n);
      const has = (l: string, n: string) => new RegExp(`(^|[^\\w$.])${n.replace(/\$/g, "\\$")}\\b`).test(l);
      for (let at = 0; at < lines.length; at++) {
        if (/^\s*import\b/.test(lines[at]!) || !names.some((n) => has(lines[at]!, n))) continue;
        // 文の終わり（カッコが閉じる所）まで。長くても 8 行
        let depth = 0;
        let end = at;
        for (let i = at; i < Math.min(lines.length, at + 8); i++) {
          for (const ch of lines[i]!) depth += ch === "(" ? 1 : ch === ")" ? -1 : 0;
          end = i;
          if (depth <= 0 && /[;)]\s*$/.test(lines[i]!)) break;
        }
        const stmt = lines.slice(at, end + 1).join("\n");
        const calls = [...stmt.matchAll(/\.([\w$]+)\(/g)].map((m) => m[1]!);
        // 渡すのは、そのファイルのものが文の主語で（文の頭。new・await・const x = の後も可）、メソッドを呼んでいる（.subscribe(…) など）文だけ。
        // 引数に渡すだけのもの（const w = start(config) の config）は、渡しているのではない
        const esc = (n: string) => n.replace(/\$/g, "\\$");
        const head = stmt.match(/^\s*(?:(?:const|let|var)\s+[\w$]+\s*=\s*)?(?:await\s+)?(?:new\s+)?([\w$]+)/)?.[1];
        const to = calls.length && head && names.includes(head) ? [...fileOf].filter(([n, f]) => f !== o && new RegExp(`(^|[^\\w$.])${esc(n)}\\b`).test(stmt)).map(([, f]) => f) : [];
        for (const [id, h] of how) {
          if (h.opt.up) continue;
          const hit = [...new Set(to.filter((f) => h.starts.includes(f)))];
          if (!hit.length) continue;
          res.push({ feature: id, handoff: { via: a, line: at + 1, from: o, to: hit, calls } });
        }
        at = end;
      }
    }
  }
  return res;
}

/**
 * 読み手から作る機能:
 * - 画面: 画面のファイル（と外枠）から import の先へたどる。URL を受けるファイルの手前で止め、呼んでいる URL のファイルと service を足す
 * - テーブル: テーブルを使うファイルから、使う側へたどる。URL を受けるファイルで止める
 */
/** そのファイルたちが呼んでいる URL を受けるファイルと、その service（service には先頭に "\0" の印。読む順で受けるファイルの後にする） */
/** 名前の語幹（summary → summar・dictionaries → dictionar） */
const wordStem = (w: string) => (w.length >= 6 ? w.replace(/(ies|y|s)$/, "") : w);

/**
 * 機能の名前と、ファイルの名前が合う、ほかのパッケージのファイル（機能の名前 → ファイル）。
 * 画面の機能（web の features/summary）から、呼ぶ URL ではつながらない API 側（ワーカーが動かす call-summarizer など）を拾うため。
 * 名前の語（- と _ で分ける）が全部、順にファイル名かフォルダ名に出るものを合うとみる（パッケージの中のパスで見る）。2 つの機能に合うときは、語の多い・長い名前の機能だけに入れる。
 * 道具（lib・utils）・テスト・組み立て役・機能のフォルダの中のファイルは入れない
 */
function namedOtherSide(list: string[], c: FeatureCtx, members: { name: string; file: string }[]): Map<string, string[]> {
  const pkgs = new Map<string, Set<string>>();
  for (const m of members) (pkgs.get(m.name) ?? pkgs.set(m.name, new Set()).get(m.name)!).add(c.pkgOf(m.file));
  const inFeature = new Set(members.map((m) => m.file));
  const res = [...pkgs.keys()].map((name) => {
    const words = name.toLowerCase().split(/[-_]/).filter(Boolean).map(wordStem);
    return { name, len: name.length, re: words.length && words.every((w) => w.length >= 4) ? new RegExp(`(^|[-_.])${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\w]*[-_]")}`) : null };
  });
  const out = new Map<string, string[]>();
  for (const f of list) {
    if (!SCAN_EXT.test(f) || isTestFile(f) || inFeature.has(f) || c.wiring.has(f) || /(^|\/)(lib|libs|utils?|helpers?|seeds?|testing|fixtures?)\//.test(f) || f.includes("node_modules/")) continue;
    const pkg = c.pkgOf(f);
    const segs = (pkg && f.startsWith(`${pkg}/`) ? f.slice(pkg.length + 1) : f).replace(/\.[^./]+$/, "").toLowerCase().split("/");
    const hits = res.filter((r) => r.re && segs.some((s) => r.re!.test(s)) && !pkgs.get(r.name)!.has(pkg));
    if (!hits.length) continue;
    const best = Math.max(...hits.map((h) => h.len));
    for (const h of hits.filter((x) => x.len === best)) (out.get(h.name) ?? out.set(h.name, []).get(h.name)!).push(f);
  }
  return out;
}

function apiSideOf(files: string[], rd: ReadersResult): string[] {
  const out = new Set<string>();
  const svc = new Set<string>();
  for (const f of files)
    for (const call of rd.calls[f] ?? [])
      for (const r of rd.routes.filter((x) => x.method === call.method && x.url === call.url)) {
        out.add(r.file);
        if (r.service?.path) svc.add(r.service.path);
      }
  return [...out, ...[...svc].filter((s) => !out.has(s)).map((s) => `\0${s}`)];
}

function readerFeatures(c: FeatureCtx, rd: ReadersResult): FeatureInfo[] {
  const out: FeatureInfo[] = [];
  const routeFiles = new Set(rd.routes.map((r) => r.file));
  const code = (f: string) => SCAN_EXT.test(f) && !isTestFile(f);
  for (const s of rd.screens) {
    if (s.layout) continue;
    const f0 = collectFeature(c, { id: `screen:${s.url}`, kind: "screen", kindLabel: "画面", kindDesc: "画面のファイルから使うもの（import の先）へたどり、呼んでいる URL を受けるファイルと service から、その先もたどった", name: s.url }, [s.file], {
      up: false,
      ok: (f) => code(f) && !routeFiles.has(f),
      stop: (f) => routeFiles.has(f),
    });
    // 呼んでいる URL を受けるファイルと service から、その先（domain・infrastructure など）もたどる
    const api = apiSideOf(f0.files, rd);
    if (!api.length) {
      out.push(f0);
      continue;
    }
    out.push(collectFeature(c, f0, [s.file], { up: false, ok: (f) => code(f) && !routeFiles.has(f), stop: (f) => routeFiles.has(f), follow: api }));
  }
  for (const [t, users] of tableUsers(rd, c.g, c.read)) {
    out.push(
      // テーブルの定義のファイルは入れるが、そこからはたどらない（ほかのテーブルを使う所まで全部つながるため）
      collectFeature(c, { id: `table:${t.name}`, kind: "table", kindLabel: "テーブル", kindDesc: "テーブルを使うファイルから、使う側へたどった（URL を受けるファイルで止める）", name: t.name }, users.length ? users : [t.file], {
        up: true,
        ok: code,
        stop: (f) => routeFiles.has(f),
        extra: users.length ? [t.file] : [],
      }),
    );
  }
  return out;
}

/**
 * 機能で絞ったときのツリーの上に出すものを足す。機能の一覧が全部そろってから決める（ほかの機能を指すため）
 * - 画面: 呼んでいる URL と、それを受ける機能
 * - テーブル: 読み書きしている所（メソッドごと）・使う機能・出てくる画面
 * - 起動の入口: 動かすコマンド・起動の流れ（入口と組み立て役と、その役目）・登録する URL
 */
function enrichFeatures(
  list: FeatureInfo[],
  x: { rd: ReadersResult; g: Graph; read: (p: string) => string | null; entries: Map<string, EntryInfo>; layout: ReturnType<typeof compileLayout> },
) {
  const plain = list.filter((f) => f.kind !== "table" && f.kind !== "screen" && f.kind !== "start");
  /** そのファイルを持つ機能（画面・テーブル・起動の入口でないもの。ファイルの少ない、狭いものを先に） */
  const featOf = (file: string) => plain.filter((f) => f.files.includes(file)).sort((a, b) => a.files.length - b.files.length)[0]?.id;
  // 画面の呼ぶ URL を先に決める（テーブルの「出てくる画面」で使う）
  for (const f of list) {
    if (f.kind === "screen" || f.kind === "feature") {
      const seen = new Set<string>();
      const calls: NonNullable<FeatureInfo["calls"]> = [];
      for (const file of f.files)
        for (const c of x.rd.calls[file] ?? []) {
          const k = `${c.method} ${c.url}`;
          if (seen.has(k)) continue;
          seen.add(k);
          const r = x.rd.routes.find((r) => r.method === c.method && r.url === c.url);
          // 受ける機能が自分なら、受けるファイルを出す
          const own = r && featOf(r.file) !== f.id ? featOf(r.file) : undefined;
          calls.push({ method: c.method, url: c.url, ...(r?.kind ? { kind: r.kind } : {}), ...(own ? { feature: own } : {}), ...(r ? { file: r.file } : {}) });
        }
      // ふつうの機能は、呼んでいるときだけ出す（画面は「呼んでいない」も出す）
      if (f.kind === "screen" || calls.length) f.calls = calls;
    }
  }
  for (const f of list) {
    if (f.kind === "table") {
      const t = x.rd.tables.find((t) => `table:${t.name}` === f.id);
      if (!t) continue;
      const users = (tableUsers({ ...x.rd, tables: [t] }, x.g, x.read)[0]?.[1] ?? []).map((u) => ({
        path: u,
        ops: tableOpsOf(x.read(u) ?? "", t.var),
        methods: methodOps(u, x.read(u) ?? "", t.var),
      }));
      // 使う機能は、実際に読み書きしている機能だけ。出てくる画面は、その機能の URL を呼ぶ画面
      const doers = users.filter((u) => u.ops.length).map((u) => u.path);
      const feats = plain.filter((p) => doers.some((u) => p.files.includes(u))).map((p) => p.id).sort();
      f.table = {
        comment: t.comment,
        users,
        feats,
        screens: list.filter((s) => s.kind === "screen" && (s.calls ?? []).some((c) => c.feature && feats.includes(c.feature))).map((s) => s.id),
      };
    }
    if (f.kind === "start") {
      const e = x.entries.get(f.name);
      const chain = f.order.filter((o) => o.sec.startsWith("起動の流れ")).map((o) => o.path);
      // 役目: profile の fileRules の説明か、ファイルの先頭のコメントの 1 文目
      const roleOf = (p: string) => x.layout.fileRule(p) || firstSentence(outlineTs(p, x.read(p) ?? "").comment);
      f.start = {
        hows: e?.hows ?? [],
        chain: chain.map((p) => ({ path: p, ...(roleOf(p) ? { role: roleOf(p) } : {}) })),
        mounts: [
          // URL を受ける機能は、名前がファイルの場所に入っているものだけ（機能が広すぎて、関係ない機能に当たらないように）。無ければファイルを開く
          ...(x.rd.mounts ?? []).filter((m) => chain.includes(m.at)).map((m) => {
            const own = plain.filter((p) => p.files.includes(m.file) && m.file.split("/").includes(p.name)).sort((a, b) => a.files.length - b.files.length)[0]?.id;
            return { ...m, ...(own ? { feature: own } : {}) };
          }),
          // 画面の一覧のファイルから、各画面へ（外枠は除く。画面の機能があればそこへ）
          ...chain.filter((p) => ROUTE_TREE.test(p)).flatMap((at) => {
            const lines = (x.read(at) ?? "").split("\n");
            return x.rd.screens
              .filter((s) => !s.layout)
              .map((s) => {
                const stem = s.file.slice(s.file.lastIndexOf("/routes/") + 1).replace(/\.[jt]sx?$/, "");
                const i = lines.findIndex((l) => /^\s*import\b/.test(l) && l.includes(stem));
                const id = `screen:${s.url}`;
                return { at, line: i + 1 || 1, prefix: s.url, file: s.file, screen: true, ...(list.some((f) => f.id === id) ? { feature: id } : {}) };
              });
          }),
        ],
      };
    }
  }
}

/** 文の 1 つ目（長ければ切る） */
function firstSentence(s: string): string {
  const one = s.split(/\n|。/)[0]?.trim() ?? "";
  return one.length > 60 ? `${one.slice(0, 60)}…` : one;
}

/** そのファイルの、テーブルを読み書きしているメソッド・関数（書き方の出てくる行より前で、一番近い宣言） */
function methodOps(path: string, text: string, v: string): { name: string; line: number; ops: string[] }[] {
  if (!isJsLike(path)) return [];
  const o = outlineTs(path, text);
  const heads = [...o.decls.flatMap((d) => [{ name: d.name, line: d.line }, ...(d.members ?? []).filter((m) => m.kind === "メソッド").map((m) => ({ name: m.name, line: m.line }))])].sort((a, b) => a.line - b.line);
  if (!heads.length) return [];
  const e = v.replace(/\$/g, "\\$");
  const re = new RegExp(`\\.(select|from|insert|update|delete|innerJoin|leftJoin)\\(\\s*${e}\\b|\\b${e}\\.(findMany|findFirst|findUnique|create|update|upsert|delete)\\(`, "g");
  const out = new Map<string, { name: string; line: number; ops: Set<string> }>();
  for (const m of text.matchAll(re)) {
    const line = text.slice(0, m.index).split("\n").length;
    const h = heads.filter((x) => x.line <= line).at(-1);
    if (!h) continue;
    const k = `${h.name}:${h.line}`;
    const cur = out.get(k) ?? { name: h.name, line: h.line, ops: new Set<string>() };
    cur.ops.add(OPS[(m[1] ?? m[2])!]!);
    out.set(k, cur);
  }
  return [...out.values()].map((m) => ({ name: m.name, line: m.line, ops: [...m.ops] }));
}

/** テーブルと、それを使うファイル（テーブルの定義のファイルを import し、テーブルの変数の名前が出てくるもの） */
const OPS: Record<string, string> = { select: "読む", from: "読む", innerJoin: "読む", leftJoin: "読む", findMany: "読む", findFirst: "読む", findUnique: "読む", insert: "足す", create: "足す", update: "書き換える", upsert: "書き換える", delete: "消す" };
/** そのファイルが、そのテーブルをどう使うか（.from(t)・.insert(t) など。Prisma は t.findMany() など） */
export function tableOpsOf(text: string, v: string): string[] {
  const e = v.replace(/\$/g, "\\$");
  const drizzle = new RegExp(`\\.(select|from|insert|update|delete|innerJoin|leftJoin)\\(\\s*${e}\\b`, "g");
  const prisma = new RegExp(`\\b${e}\\.(findMany|findFirst|findUnique|create|update|upsert|delete)\\(`, "g");
  return [...new Set([...text.matchAll(drizzle), ...text.matchAll(prisma)].map((m) => OPS[m[1]!]!))];
}

function tableUsers(rd: ReadersResult, g: Graph, read: (p: string) => string | null): [ReadersResult["tables"][number], string[]][] {
  return rd.tables.map((t) => {
    const re = new RegExp(`\\b${t.var.replace(/\$/g, "\\$")}\\b`);
    return [t, [...(g.importers.get(t.file) ?? [])].filter((f) => SCAN_EXT.test(f) && !isTestFile(f) && re.test(read(f) ?? ""))];
  });
}

/** x.ts と対になるテストのファイルの名前（x.test.ts・x.spec.ts・__tests__/x.ts など） */
function stemOf(p: string) {
  const name = p.split("/").at(-1) ?? p;
  return name.replace(/\.(test|spec)(?=\.[cm]?[jt]sx?$)/, "").replace(/\.[cm]?[jt]sx?$/, "");
}

/** このファイルのテスト: 名前が対になるテスト、このファイルを import しているテスト */

function testsOf(path: string, importers: string[], list: string[], rules: PairRule[]): string[] {
  if (isTestFile(path)) return [];
  const set = new Set(list);
  const byRule = rules.map((r) => r(path)).filter((t): t is string => !!t && t !== path && set.has(t));
  if (!isJsLike(path)) return [...new Set(byRule)];
  const stem = stemOf(path);
  const out = new Set([...byRule, ...importers.filter(isTestFile)]);
  for (const f of list) if (isTestFile(f) && /\.(test|spec)\.[cm]?[jt]sx?$/.test(f) && stemOf(f) === stem) out.add(f);
  // 名前が対になるものを先に
  const rank = (f: string) => (byRule.includes(f) ? 2 : stemOf(f) === stem ? 1 : 0);
  return [...out].sort((a, b) => rank(b) - rank(a) || a.localeCompare(b)).slice(0, 20);
}

/** テストのファイルの本体: 名前が対になるファイル、テストが import しているファイル（テストでないもの） */
function sourcesOf(path: string, g: Graph, list: string[], rules: PairRule[]): string[] {
  // profile の testPairs で、このテストに当たる本体
  const byRule = rules.length ? list.filter((f) => f !== path && !isTestFile(f) && rules.some((r) => r(f) === path)) : [];
  if (byRule.length) return byRule.slice(0, 10);
  const stem = stemOf(path);
  const imported = [...(g.imports.get(path)?.keys() ?? [])].filter((f) => !isTestFile(f));
  const pair = imported.filter((f) => stemOf(f) === stem);
  if (pair.length) return pair;
  const named = list.filter((f) => !isTestFile(f) && isJsLike(f) && stemOf(f) === stem);
  // 名前が同じものが 1 つだけなら、それ。無ければ import しているもの（値として）
  if (named.length === 1) return named;
  return imported.filter((f) => g.imports.get(path)?.get(f) === false).slice(0, 10);
}
