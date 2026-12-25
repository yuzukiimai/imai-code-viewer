// 開いているプロジェクトを、必要になったときに組み立てて持っておく。
// 1 つのサーバーで、いくつものフォルダを同時に見られる。
import { existsSync, mkdirSync, watch, type FSWatcher } from "node:fs";
import { isAbsolute, relative } from "node:path";
import { createCodeService, type CodeService } from "../code/code-service.ts";
import { createChangeService, type ChangeService } from "../changes/change-service.ts";
import { changePrompt, patchPathsFor } from "../changes/change-prompt.ts";
import { createReviewService, type ReviewService } from "../changes/review-service.ts";
import { createSummaryService, type SummaryService } from "../changes/summary-service.ts";
import { createJaBatchService, type JaBatchService } from "../learn/ja-batch-service.ts";
import { MODELS, type Config } from "../config.ts";
import { createFileSource, isGitRepo, type FileSource } from "../files/file-source.ts";
import { createGitService, type GitService } from "../git/git-service.ts";
import { HttpError } from "../http/respond.ts";
import { createEventHub, type EventHub } from "../http/sse.ts";
import { createGlossaryService, type GlossaryService } from "../learn/glossary-service.ts";
import { createMapFixService, type MapFixService } from "../learn/map-fix-service.ts";
import { createFlowTracer, type FlowTracer } from "../lsp/flow.ts";
import { createUsageService, type UsageService } from "../code/usage.ts";
import { createTourService, type TourService } from "../learn/tour-service.ts";
import { createConvertService, type ConvertService } from "../learn/convert-service.ts";
import { createTranslationService, type TranslationService } from "../learn/translation-service.ts";
import { createNavService, type NavService } from "../lsp/nav-service.ts";
import { createNoteService, type NoteService } from "../notes/note-service.ts";
import { createReadService, type ReadService } from "../reads/read-service.ts";
import { createThreadService, type ThreadService } from "../threads/thread-service.ts";
import type { FeatureInfo } from "../../shared/types.ts";
import { loadProfile, type Profile } from "./profile.ts";
import { createProfileDraftService, type ProfileDraftService } from "./profile-draft-service.ts";
import type { Registry } from "./registry.ts";
import type { CheckoutInfo, ProjectInfo } from "../../shared/types.ts";

export type Project = {
  info: ProjectInfo;
  /** プロジェクトの設定（profile.json）。毎回読む（書き換えたらすぐ効く） */
  profile: () => Profile;
  files: FileSource;
  threads: ThreadService;
  notes: NoteService;
  reads: ReadService;
  ja: TranslationService;
  tours: TourService;
  convert: ConvertService;
  glossary: GlossaryService;
  mapFix: MapFixService;
  profileDraft: ProfileDraftService;
  flow: FlowTracer;
  usage: UsageService;
  nav: NavService;
  code: CodeService;
  changes: ChangeService;
  git: GitService;
  review: ReviewService;
  summary: SummaryService;
  jaBatch: JaBatchService;
  events: EventHub;
  close(): void;
};

/** ファイルの変更を見張るときに、見ないもの */
const WATCH_IGNORE = /(^|\/)(\.git|node_modules|dist|build|\.venv|__pycache__)(\/|$)/;

/** ステージ・コミット・ブランチが変わったときに書き換わるもの（ターミナルなど、アプリの外での操作も映すため） */
const GIT_STATE = /^\.git\/(index|HEAD|packed-refs|[A-Z_]+_HEAD|refs\/.*)$/;

/** フォルダの中の変更を見張る。少し待ってから、変わったファイルの名前（ルートからのパス）をまとめて渡す */
function watchFolder(root: string, onChange: (names: string[]) => void, onGit: () => void, dataHome: string): FSWatcher | null {
  let timer: NodeJS.Timeout | undefined;
  let gitTimer: NodeJS.Timeout | undefined;
  const names = new Set<string>();
  // 保存データの場所がこのフォルダの中にあれば（アプリ自身のフォルダを見ているとき）、そこは見ない。
  // 見ると、質問や訳を保存するたびに「ファイルが変わった」になり、読み直しが続くため
  const rel = relative(root, dataHome).split("\\").join("/");
  const inside = rel && !rel.startsWith("..") && !isAbsolute(rel) ? `${rel}/` : null;
  try {
    // recursive は macOS・Windows と、新しい Node の Linux で使える
    return watch(root, { recursive: true }, (_e, name) => {
      if (name && GIT_STATE.test(String(name).split("\\").join("/"))) {
        clearTimeout(gitTimer);
        gitTimer = setTimeout(onGit, 300);
        return;
      }
      if (name && WATCH_IGNORE.test(String(name))) return;
      if (name && inside && `${String(name).split("\\").join("/")}/`.startsWith(inside)) return;
      if (name) names.add(String(name).split("\\").join("/"));
      clearTimeout(timer);
      timer = setTimeout(() => {
        const list = [...names];
        names.clear();
        onChange(list);
      }, 300);
    });
  } catch {
    return null;
  }
}

export function createWorkspace(config: Config, registry: Registry) {
  const open = new Map<string, Project>();

  function build(info: ProjectInfo): Project {
    if (!existsSync(info.root)) throw new HttpError(410, "取り出したフォルダを消してあります。もう一度取り出してください");
    const dataDir = registry.dataDirOf(info.id);
    mkdirSync(dataDir, { recursive: true });
    // 取り出した PR/MR・ブランチは、元のプロジェクトの設定（profile.json）を使う
    const profileDir = info.parentId ? registry.dataDirOf(info.parentId) : dataDir;
    const profile = () => loadProfile(profileDir);
    const events = createEventHub();
    const files = createFileSource(info.root, { isGit: info.isGit, maxFileBytes: config.maxFileBytes, dataHome: config.dataHome });
    const changes = createChangeService({ root: info.root, isGit: info.isGit, checkout: info.checkout, baseRef: () => profile().map?.baseRef });
    const gitService = createGitService({ root: info.root, isGit: info.isGit, checkout: !!info.checkout, files, emit: events.emit, onChanged: () => changes.invalidate() });
    const threads = createThreadService({
      config,
      root: info.root,
      isGit: info.isGit,
      dataDir,
      files,
      profile,
      emit: events.emit,
      async changeContext(t) {
        // 地図の画面への質問は、変更ではなく、その機能のまとめ（コードから集めたもの）を渡す
        if (t.page === "map") return mapContext(code, t.ref);
        const c = await changes.summary();
        if (!c) return "";
        const which = patchPathsFor(t, c);
        const patch = which ? await changes.patch(which === "all" ? undefined : which) : "";
        return changePrompt(t, c, info.checkout, patch);
      },
    });
    const notes = createNoteService({ root: info.root, isGit: info.isGit, dataDir, files, emit: events.emit });
    const reads = createReadService({ dataDir, files, emit: events.emit });
    const learnDeps = { config, root: info.root, dataDir, files, profile, models: MODELS, emit: events.emit };
    const ja = createTranslationService(learnDeps);
    const tours = createTourService(learnDeps);
    const convert = createConvertService(learnDeps);
    const glossary = createGlossaryService(learnDeps);
    const mapFix = createMapFixService(learnDeps);
    const nav = createNavService({ root: info.root, files, profile });
    const code = createCodeService({ files, profile });
    const flow = createFlowTracer({
      root: info.root,
      lspFor: nav.lspFor,
      toLocation: nav.toLocation,
      read: (p) => {
        const r = files.read(p);
        return "text" in r ? r.text : null;
      },
      readers: () => code.readers(),
      signals: () => code.signals(),
      client: () => profile().readers?.client,
    });
    const usage = createUsageService({ files });
    const review = createReviewService({ config, root: info.root, dataDir, checkout: info.checkout, files, profile });
    const jaBatch = createJaBatchService({ config, dataDir, files, ja, changes, emit: events.emit });
    const summary = createSummaryService({ config, root: info.root, dataDir, checkout: info.checkout, changes, profile, models: MODELS, emit: events.emit });
    const profileDraft = createProfileDraftService({
      config,
      root: info.root,
      dataDir,
      profileDir,
      files,
      profile,
      emit: events.emit,
      onApplied: () => {
        flow.invalidate();
        usage.invalidate();
      },
    });
    const watcher = watchFolder(info.root, (names) => {
      nav.filesChanged(names);
      code.filesChanged(names);
      flow.invalidate();
      usage.invalidate();
      changes.invalidate();
      events.emit({ type: "files-changed", ...(names.length <= 500 ? { paths: names } : {}) });
    }, () => {
      changes.invalidate();
      events.emit({ type: "git-changed" });
    }, config.dataHome);
    return {
      info,
      profile,
      files,
      threads,
      notes,
      reads,
      ja,
      tours,
      convert,
      glossary,
      mapFix,
      profileDraft,
      flow,
      usage,
      nav,
      code,
      changes,
      git: gitService,
      review,
      summary,
      jaBatch,
      events,
      close() {
        watcher?.close();
        threads.stopAll();
        nav.close();
      },
    };
  }

  return {
    /** フォルダを開く（一覧に足し、組み立てる） */
    openFolder(path: string): ProjectInfo {
      const info = registry.open(path, isGitRepo(path));
      open.get(info.id)?.close();
      open.set(info.id, build(info));
      return info;
    },
    /** 取り出した PR/MR・ブランチのフォルダを開く（登録し直し、組み立て直す） */
    openChild(path: string, parent: ProjectInfo, checkout: CheckoutInfo): ProjectInfo {
      const info = registry.open(path, true, { parentId: parent.id, parentName: parent.name, checkout });
      open.get(info.id)?.close();
      open.set(info.id, build(info));
      return info;
    },
    /** 組み立てたものを捨てる（一覧には残す） */
    close(id: string) {
      open.get(id)?.close();
      open.delete(id);
    },
    get(id: string): Project {
      let p = open.get(id);
      if (!p) {
        const info = registry.get(id);
        if (!info) throw new HttpError(404, "プロジェクトが見つかりません。もう一度フォルダを選んでください");
        p = build(info);
        open.set(id, p);
      }
      return p;
    },
    forget(id: string) {
      open.get(id)?.close();
      open.delete(id);
      registry.forget(id);
    },
    closeAll() {
      for (const p of open.values()) p.close();
      open.clear();
    },
  };
}

export type Workspace = ReturnType<typeof createWorkspace>;

/** 機能の地図への質問に添える、その機能のまとめ */
function mapContext(code: { features(): FeatureInfo[] }, ref: string | undefined): string {
  const f = ref ? code.features().find((x) => x.id === ref) : undefined;
  if (!f) return "";
  const lines = f.order.slice(0, 80).map((o) => `${o.sec}: ${o.path}`);
  const hand = (f.handoffs ?? []).map((h) => `組み立て役 ${h.via}:${h.line} が ${h.from} を ${h.to.join("・")} につなぐ`);
  return `\n\nこの機能のまとめ（コードから集めたもの。${f.kindLabel}「${f.name}」。${f.kindDesc}）:\n\`\`\`\n${[...lines, ...(f.order.length > 80 ? [`…ほか ${f.order.length - 80} ファイル`] : []), ...hand].join("\n")}\n\`\`\``;
}
