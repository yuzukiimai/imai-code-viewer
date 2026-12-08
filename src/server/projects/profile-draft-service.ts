// profile.json の下書きを Claude に作らせる（第5段の 14）。
// - Claude にはフォルダの形（フォルダごとのファイルの数・package.json・文書）と書き方の説明を渡し、README・文書・コードを読ませて JSON を作らせる
// - 届いた下書きは、本体で確かめる: 正規表現が正しいか・合うファイルがあるか・パスがあるか。
//   さらに、今の profile.json に下書きを重ねたもので、機能・URL・データの流れなどがいくつになるかを数える（コードを読む所をそのまま使う）
// - 画面で項目ごとに選んで、profile.json に入れる。入れる前の profile.json は profile.prev.json に残す
// - 地図の章（map.sections）・ツアー・前提知識は大きいので、下書きでは作らない（ツアーは「コードツアー」で作れる）
import { copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { ProfileCheck, ProfileDraftState, ProfilePreview, ServerEvent } from "../../shared/types.ts";
import type { Config } from "../config.ts";
import { runClaudeJson } from "../claude/json-job.ts";
import { jobSystemPrompt } from "../claude/prompts.ts";
import { createCodeService, isTestFile } from "../code/code-service.ts";
import type { FileSource } from "../files/file-source.ts";
import { HttpError } from "../http/respond.ts";
import { readJsonFile, writeJsonFile } from "../store/json-file.ts";
import { parseProfile, profilePath, type Profile } from "./profile.ts";

/** 下書きで作る項目（この順に画面に出す） */
export const DRAFT_KEYS = ["description", "glossary", "packages", "importAliases", "layers", "fileRules", "testPairs", "assembly", "features", "entries", "readers", "signals", "docs", "map"] as const;
type DraftKey = (typeof DRAFT_KEYS)[number];
/** map は、頭の文・フォルダの役割の文書・比べる元だけ（章は人が書く） */
const MAP_KEYS = ["intro", "dirsDoc", "baseRef"];

export type ProfileDraftDeps = {
  config: Config;
  root: string;
  dataDir: string;
  /** profile.json を置くフォルダ（取り出した PR などは元のプロジェクト） */
  profileDir: string;
  files: FileSource;
  profile: () => Profile;
  emit: (e: ServerEvent) => void;
  /** profile.json を書き換えた後（覚えているものを捨てる） */
  onApplied: () => void;
};

const isCode = (f: string) => /\.(c|m)?[jt]sx?$/.test(f) && !/\.d\.ts$/.test(f);

/** フォルダの形を、Claude に渡す文にする */
export function repoFacts(list: string[], read: (p: string) => string | null): string {
  const dirs = new Map<string, number>();
  for (const f of list) {
    const parts = f.split("/");
    for (let d = 1; d < parts.length && d <= 4; d++) {
      const k = parts.slice(0, d).join("/");
      dirs.set(k, (dirs.get(k) ?? 0) + 1);
    }
  }
  const key = (d: string) => d.split("/").join("\0");
  const tree = [...dirs]
    .filter(([, n]) => n >= 2)
    .sort(([a], [b]) => (key(a) < key(b) ? -1 : 1))
    .slice(0, 250)
    .map(([d, n]) => `${"  ".repeat(d.split("/").length - 1)}${d.split("/").at(-1)}/ (${n})`);
  const pkgs = list
    .filter((f) => /(^|\/)package\.json$/.test(f))
    .slice(0, 20)
    .map((f) => {
      try {
        const j = JSON.parse(read(f) ?? "{}") as { name?: string; dependencies?: object; devDependencies?: object };
        const deps = Object.keys({ ...j.dependencies, ...j.devDependencies });
        return `- ${f}${j.name ? `（${j.name}）` : ""}: ${deps.slice(0, 40).join(", ")}`;
      } catch {
        return `- ${f}`;
      }
    });
  const docs = list.filter((f) => /\.mdx?$/i.test(f) && !/(^|\/)(CHANGELOG|LICENSE)/i.test(f)).slice(0, 80);
  return [`ファイルの数: ${list.length}`, "", "フォルダ（かっこの中はファイルの数。4 段まで）:", ...tree, "", "package.json と依存:", ...(pkgs.length ? pkgs : ["（無い）"]), "", "文書:", ...(docs.length ? docs.map((d) => `- ${d}`) : ["（無い）"])].join("\n");
}

const SPEC = `書く項目（どれも省いてよい。このリポジトリに当てはまらないもの・自信がないものは書かない）。正規表現は JavaScript の書き方で、ルートからのパス（区切りは /）に当てる。JSON の文字列なので \\ は \\\\ と書く:
- description: このプロジェクトが何をするものか（2〜4 文。業務の言葉で）
- glossary: 業務の言葉（このプロジェクトでコードを読む人がつまずく言葉。一般的なプログラミングの言葉は入れない）。[{ "term": "言葉", "aliases": ["コードでの名前など"], "desc": "説明（1〜2 文）" }]。20 個まで
- packages: モノレポのまとまり（パスを短く見せる）。[{ "name": "api", "root": "app/api/src" }]
- importAliases: import の別名 → フォルダ。{ "@/": "app/web/src/" }。tsconfig の paths で決まるものは書かない
- layers: フォルダの役目（置き場所）。[{ "pattern": 正規表現, "name": 短い名前, "desc": 1〜2 文, "color": "entry" | "work" | "rule" | "data" | "view" | "other" }]。上から順に当て、最初に合うものを使う。読む順にも使うので、入口（URL を受ける所など）→ 仕事の手順 → 決まり・型 → データ（DB・外とのやり取り）の順に並べる。画面は view。テストのフォルダがあれば先頭に置く
- fileRules: ファイルの名前で決まる説明。[{ "pattern": 正規表現, "desc": 説明 }]。このプロジェクトの決まった名前（handler.ts・schema.ts など）だけ。package.json・tsconfig.json・Dockerfile などのよくあるものは本体が知っているので要らない
- testPairs: テストの置き場所が、本体と名前で対にならないとき。[{ "src": 本体の正規表現, "test": テストのパス（$1 などで src のかっこの中に置き換える） }]。a.ts と a.test.ts のような対は本体が見つけるので要らない
- assembly: 組み立て役（部品を全部つなぐファイル。container.ts・app.ts・index.ts など）の正規表現の配列。機能を集めるとき、ここから先へはたどらない
- features: 機能の分け方。[{ "kind": 英字の id, "label": 名前, "group": 正規表現（かっこの中が機能の名前）, "traverse": "down" | "up", "within": たどってよいファイルの正規表現, "stop": 入れるが先へたどらないファイルの正規表現, "desc": 説明 }]。group に合うファイルを入口にして、down なら import の先へ、up なら使う側へたどって集める。1 つの機能が数十ファイルに収まるように within・stop で絞る。テーブル・画面・起動の入口の機能は本体が作るので要らない
- entries: 入口（URL を受けるファイル・ワーカー・バッチなど）。[{ "kind": 英字の id, "label": 名前, "pattern": 正規表現 }]。package.json の scripts・Dockerfile から起動するファイルは本体が探すので要らない
- readers: URL・テーブル・画面の読み方。{ "routes": { "use": "hono" | "express", "files": 正規表現 }, "tables": { "use": "drizzle" | "prisma", "files": 正規表現 }, "screens": { "use": "tanstack" | "next-app" | "next-pages", "dir": ルートのフォルダ }, "client": 画面から API を呼ぶ Hono の RPC のクライアントの変数名 }。使っていないものは書かない
- signals: import ではつながっていない、同じ名前で結ばれた送る側と受け取る側（DB の通知・キュー・イベント・SSE など）。[{ "kind": 英字の id, "label": 名前, "send": 正規表現（かっこの中が名前）, "receive": 正規表現, "files": 読むファイルの正規表現, "upTo": 送る・受け取るファイルから使う側へさかのぼって、送る側・受け取る側にするファイルの正規表現（service・ワーカーなど）, "stop": さかのぼるときに越えないファイルの正規表現 }]。pg_notify・LISTEN・publish/subscribe・emit/on・SSE のよくある書き方は本体が探すので、それと違う書き方だけ
- docs: { "rules": [{ "pattern": ファイルの正規表現, "doc": 文書のパス, "why": そのファイルを読む・書くときに、その文書を読む理由 }] }。コーディング規約などの文書がある場合
- map: { "intro": 全体の地図のページの頭の文（Markdown。初学者向けに、全体の作りを 3〜6 文で）, "dirsDoc": フォルダの役割の表（1 列目がパスの Markdown の表）がある文書のパス, "baseRef": みんなが使うブランチ（origin/develop など。remote のブランチを確かめる） }`;

export function draftPrompt(facts: string, current: Record<string, unknown>): string {
  // 大きい項目（地図の章・ツアー・前提知識）は渡さない
  const cur = Object.fromEntries(Object.entries(current).filter(([k]) => (DRAFT_KEYS as readonly string[]).includes(k)));
  if (cur.map && typeof cur.map === "object") {
    const m = Object.fromEntries(Object.entries(cur.map).filter(([k]) => MAP_KEYS.includes(k)));
    if (Object.keys(m).length) cur.map = m;
    else delete cur.map;
  }
  const curText = JSON.stringify(cur, null, 1);
  return `このリポジトリの profile.json の下書きを作ってください。profile.json は、コードを読むアプリ（このリポジトリを初学者が読むのを助ける）に、このプロジェクト固有のこと（フォルダの役目・機能の分け方・入口・業務の言葉など）を教える設定です。

フォルダの形:
${facts}

${Object.keys(cur).length ? `今の profile.json（合っている所は残し、足りない所を足す。直すべき所は直す）:\n${curText.length > 8000 ? `${curText.slice(0, 8000)}\n…（後ろは略）` : curText}` : "今の profile.json はありません。"}

${SPEC}

やること:
- README・docs などの文書と、package.json・tsconfig・主なフォルダのコードを Read・Grep・Glob で読み、確かめたことだけを書く。推測で書かない
- 正規表現は、実際のパスに合うかを Glob で確かめる
- 説明の文は日本語で、平易な言葉で、初学者向けに書く
- 次の形の JSON（オブジェクト 1 つ）だけを出力する: { "description": …, "layers": [...], … }`;
}

/** 下書きから、作る項目だけを取り出して形を整える（parseProfile で確かめる） */
export function normalizeDraft(raw: unknown): Record<string, unknown> {
  const r = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const p = parseProfile(r) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of DRAFT_KEYS) {
    if (!(k in r)) continue;
    let v = k === "map" ? Object.fromEntries(Object.entries((p.map ?? {}) as object).filter(([mk]) => MAP_KEYS.includes(mk))) : p[k];
    v = v === undefined ? undefined : JSON.parse(JSON.stringify(v));
    const empty = v == null || v === "" || (Array.isArray(v) && !v.length) || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v as object).length) || (k === "docs" && !((v as { rules: unknown[] }).rules ?? []).length);
    if (!empty) out[k] = v;
  }
  return out;
}

/** 今の profile.json に、下書きの項目を重ねる。map は、章などを残して上書きする */
export function mergeProfile(current: Record<string, unknown>, draft: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const out = { ...current };
  for (const k of keys) {
    if (!(k in draft)) continue;
    out[k] = k === "map" ? { ...((current.map as object) ?? {}), ...(draft.map as object) } : draft[k];
  }
  return out;
}

/** 下書きの正規表現・パスを確かめる */
export function checkDraft(draft: Record<string, unknown>, list: string[], read: (p: string) => string | null): ProfileCheck[] {
  const d = parseProfile(draft);
  const out: ProfileCheck[] = [];
  const set = new Set(list);
  const re = (p: string) => {
    try {
      return new RegExp(p);
    } catch {
      return null;
    }
  };
  /** 正規表現に合うファイルを数える */
  const files = (key: string, what: string, p: string | undefined, pool = list) => {
    if (!p) return null;
    const r = re(p);
    if (!r) {
      out.push({ key, what, level: "error", note: `正規表現が正しくありません: ${p}` });
      return null;
    }
    const n = pool.filter((f) => r.test(f)).length;
    out.push({ key, what, level: n ? "ok" : "warn", note: n ? `${n} ファイルに合う` : `合うファイルがありません: ${p}` });
    return r;
  };
  const path = (key: string, what: string, p: string) => out.push({ key, what, level: set.has(p) ? "ok" : "warn", note: set.has(p) ? `${p} がある` : `${p} がありません` });
  const dir = (key: string, what: string, p: string) => {
    const pre = p.replace(/\/*$/, "/");
    const n = list.filter((f) => f.startsWith(pre)).length;
    out.push({ key, what, level: n ? "ok" : "warn", note: n ? `${pre} に ${n} ファイル` : `${pre} がありません` });
  };
  for (const l of d.layers ?? []) files("layers", l.name, l.pattern);
  for (const l of d.fileRules ?? []) files("fileRules", l.desc.slice(0, 24), l.pattern);
  for (const p of d.packages ?? []) dir("packages", p.name, p.root);
  for (const [a, p] of Object.entries(d.importAliases ?? {})) dir("importAliases", a, p);
  for (const t of d.testPairs ?? []) {
    const r = re(t.src);
    if (!r) {
      out.push({ key: "testPairs", what: t.test, level: "error", note: `正規表現が正しくありません: ${t.src}` });
      continue;
    }
    const pairs = new Set(list.filter((f) => !isTestFile(f)).flatMap((f) => {
      const m = f.match(r);
      const to = m ? t.test.replace(/\$(\d)/g, (_, i) => m[Number(i)] ?? "") : "";
      return to && set.has(to) ? [to] : [];
    }));
    out.push({ key: "testPairs", what: t.test, level: pairs.size ? "ok" : "warn", note: pairs.size ? `テスト ${pairs.size} 個が対になる` : "対になるテストが見つかりません" });
  }
  for (const a of d.assembly ?? []) files("assembly", a, a);
  for (const f of d.features ?? []) {
    const r = files("features", `${f.label} の group`, f.group);
    if (r && list.some((x) => r.test(x))) {
      const names = new Set(list.map((x) => x.match(r)?.[1]).filter(Boolean));
      if (!names.size) out.push({ key: "features", what: f.label, level: "warn", note: "group にかっこが無いか、かっこの中が空です" });
    }
    files("features", `${f.label} の within`, f.within);
    files("features", `${f.label} の stop`, f.stop);
  }
  for (const e of d.entries ?? []) files("entries", e.label, e.pattern);
  const rd = d.readers ?? {};
  files("readers", "URL（routes）の files", rd.routes?.files);
  files("readers", "テーブル（tables）の files", rd.tables?.files);
  if (rd.screens?.dir) dir("readers", "画面（screens）の dir", rd.screens.dir);
  // 書き方は、コードのファイルの中身で数える
  const code = list.filter(isCode).slice(0, 5000);
  const texts = new Map<string, string>();
  const text = (f: string) => {
    if (!texts.has(f)) texts.set(f, read(f) ?? "");
    return texts.get(f)!;
  };
  for (const s of d.signals ?? []) {
    const pool = s.files && re(s.files) ? code.filter((f) => re(s.files!)!.test(f)) : code;
    if (s.files) files("signals", `${s.label} の files`, s.files);
    for (const [side, p] of [["send", s.send], ["receive", s.receive]] as const) {
      if (!p) continue;
      const r = re(p);
      if (!r) {
        out.push({ key: "signals", what: `${s.label} の ${side}`, level: "error", note: `正規表現が正しくありません: ${p}` });
        continue;
      }
      const n = pool.filter((f) => r.test(text(f))).length;
      out.push({ key: "signals", what: `${s.label} の ${side}`, level: n ? "ok" : "warn", note: n ? `${n} ファイルに書き方がある` : "書き方が見つかりません" });
    }
    files("signals", `${s.label} の upTo`, s.upTo);
    files("signals", `${s.label} の stop`, s.stop);
  }
  for (const r of d.docs?.rules ?? []) {
    files("docs", r.doc, r.pattern);
    path("docs", r.doc, r.doc);
  }
  if (d.map?.dirsDoc) path("map", "dirsDoc", d.map.dirsDoc);
  return out;
}

/** 下書きを重ねた profile で、機能・URL などがいくつになるか */
export function previewProfile(files: FileSource, profile: Profile): ProfilePreview {
  const code = createCodeService({ files, profile: () => profile });
  const feats = code.features();
  const kinds = [...new Set(feats.map((f) => f.kindLabel))];
  const rd = code.readers();
  const sig = code.signals();
  const entries = code.entries();
  const layerOf = (f: string) => (profile.layers ?? []).some((l) => {
    try {
      return new RegExp(l.pattern).test(f);
    } catch {
      return false;
    }
  });
  const noLayer = files.list().filter((f) => isCode(f) && !isTestFile(f) && !layerOf(f));
  return {
    features: kinds.map((k) => {
      const fs = feats.filter((f) => f.kindLabel === k);
      return {
        kindLabel: k,
        count: fs.length,
        examples: fs.slice(0, 6).map((f) => `${f.name}（${f.files.length}）`),
        big: fs.filter((f) => f.files.length > 80).map((f) => `${f.name}（${f.files.length}）`),
      };
    }),
    routes: rd.routes.length,
    tables: rd.tables.length,
    screens: rd.screens.length,
    signals: { count: sig.length, both: sig.filter((s) => s.senders.length && s.receivers.length).length },
    entries: [...new Set(entries.map((e) => e.kindLabel))].map((k) => ({ kindLabel: k, count: entries.filter((e) => e.kindLabel === k).length })),
    noLayer: { count: noLayer.length, examples: noLayer.slice(0, 8) },
  };
}

export function createProfileDraftService(deps: ProfileDraftDeps) {
  const file = join(deps.dataDir, "profile-draft.json");
  const st = readJsonFile<{ job?: ProfileDraftState["job"] }>(file, {});
  if (st.job?.status === "pending") st.job = { status: "error", error: "途中で止まりました" };
  const save = () => {
    writeJsonFile(file, st);
    deps.emit({ type: "profile-draft-changed" });
  };
  const target = profilePath(deps.profileDir);
  const current = () => readJsonFile<Record<string, unknown>>(target, {});
  const read = (p: string) => {
    const r = deps.files.read(p);
    return "text" in r ? r.text : null;
  };

  return {
    state: (): ProfileDraftState => ({ path: target, current: current(), job: st.job }),
    start(model: string) {
      if (st.job?.status === "pending") throw new HttpError(409, "下書きを作っている途中です");
      const prompt = draftPrompt(repoFacts(deps.files.list(), read), current());
      st.job = { status: "pending", model };
      save();
      runClaudeJson(prompt, { config: deps.config, root: deps.root, system: jobSystemPrompt(deps.profile()), model })
        .then((res) => {
          const draft = normalizeDraft(res);
          if (!Object.keys(draft).length) throw new Error("下書きに使える項目がありませんでした");
          const list = deps.files.list();
          const checks = checkDraft(draft, list, read);
          const preview = previewProfile(deps.files, parseProfile(mergeProfile(current(), draft, Object.keys(draft))));
          st.job = { status: "done", model, at: new Date().toISOString(), draft, checks, preview };
        })
        .catch((e: Error) => {
          st.job = { status: "error", model, error: e.message };
        })
        .finally(save);
    },
    /** 選んだ項目を profile.json に入れる。前の profile.json は profile.prev.json に残す */
    apply(keys: string[]) {
      const draft = st.job?.status === "done" ? st.job.draft : undefined;
      if (!draft) throw new HttpError(409, "下書きがありません");
      const pick = keys.filter((k) => k in draft);
      if (!pick.length) throw new HttpError(400, "入れる項目を選んでください");
      if (existsSync(target)) copyFileSync(target, join(deps.profileDir, "profile.prev.json"));
      writeJsonFile(target, mergeProfile(current(), draft, pick));
      deps.onApplied();
      save();
      return pick;
    },
    dismiss() {
      if (st.job?.status === "pending") throw new HttpError(409, "下書きを作っている途中です");
      st.job = undefined;
      save();
    },
  };
}

export type ProfileDraftService = ReturnType<typeof createProfileDraftService>;

export const isDraftKey = (k: string): k is DraftKey => (DRAFT_KEYS as readonly string[]).includes(k);
