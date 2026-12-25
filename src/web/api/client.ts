// サーバーの API を呼ぶ道具。型は src/shared/types.ts と共通。
import type { Layout } from "../../shared/layout.ts";
import type {
  ClaudeUsage,
  TerminalInfo,
  WalkResult,
  BlameInfo,
  EntryPaths,
  FeatureInfo,
  MapData,
  MapGuide,
  MapCheck,
  PrimerCategory,
  UsageResult,
  TourStep,
  FlowResult,
  MapFixState,
  ProfileDraftState,
  ReadersResult,
  SignalInfo,
  FileSummary,
  CallDir,
  JaBatchMode,
  JaBatchState,
  CallsResult,
  RelatedDocs,
  BrowseResult,
  ChangeSummary,
  ConvertKind,
  ProjectDataSummary,
  ConvertResult,
  ConvertRules,
  ConvertState,
  ChangesResult,
  FileDiff,
  OpenCheckoutBody,
  RefsResult,
  ReviewComments,
  FileText,
  GitDiff,
  GitStatus,
  GlossaryEntry,
  GlossaryState,
  HoverResult,
  JaGrain,
  JaStates,
  JaState,
  ModelOption,
  NavResult,
  NewNoteBody,
  NewThreadBody,
  Note,
  ProjectInfo,
  PushPlan,
  Reads,
  ReplyBody,
  SearchQuery,
  SearchResult,
  SymbolResult,
  Thread,
  Tour,
  FetchResult,
} from "../../shared/types.ts";

export type NavKind = "definition" | "implementation" | "references";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "content-type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? `エラー（${res.status}）`);
  return data as T;
}

const q = (v: string) => encodeURIComponent(v);

/** 質問・返信・メモを書いたときに知らせる（detail はファイルのパス。画面への質問なら null）。
 * 仮のタブで書いたら、そのタブを残すため（Panes.tsx） */
export const WROTE_EVENT = "icv-wrote";
function wrote<T extends { path?: string | null }>(x: T): T {
  dispatchEvent(new CustomEvent(WROTE_EVENT, { detail: x.path ?? null }));
  return x;
}

export const api = {
  projects: () => request<{ projects: ProjectInfo[] }>("GET", "/api/projects").then((r) => r.projects),
  openProject: (path: string) => request<{ project: ProjectInfo }>("POST", "/api/projects", { path }).then((r) => r.project),
  forgetProject: (id: string) => request("DELETE", `/api/projects/${q(id)}`),
  projectData: (id: string) => request<ProjectDataSummary>("GET", `/api/projects/${q(id)}/data`),
  orphanData: () => request<{ orphans: ProjectDataSummary[] }>("GET", "/api/orphan-data").then((r) => r.orphans),
  purgeOrphan: (id: string) => request<{ ok: true; warnings: string[] }>("DELETE", `/api/orphan-data/${q(id)}`),
  purgeProject: (id: string) => request<{ ok: true; warnings: string[] }>("DELETE", `/api/projects/${q(id)}/data`),
  project: (id: string) => request<{ project: ProjectInfo }>("GET", `/api/projects/${q(id)}`).then((r) => r.project),
  browse: (path?: string) => request<BrowseResult>("GET", `/api/browse${path ? `?path=${q(path)}` : ""}`),
  models: () => request<{ models: ModelOption[] }>("GET", "/api/models").then((r) => r.models),

  files: (id: string) => request<{ files: string[] }>("GET", `/api/projects/${q(id)}/files`).then((r) => r.files),
  ignoredFiles: (id: string) => request<{ files: string[]; capped: boolean }>("GET", `/api/projects/${q(id)}/ignored-files`),
  file: (id: string, path: string) => request<FileText>("GET", `/api/projects/${q(id)}/file?path=${q(path)}`),
  blame: (id: string, path: string, line: number) => request<BlameInfo>("GET", `/api/projects/${q(id)}/blame?path=${q(path)}&line=${line}`),
  rawUrl: (id: string, path: string) => `/api/projects/${q(id)}/raw?path=${q(path)}`,
  /** HTML のプレビュー用。パスの形なので、HTML の中の相対パスもそのまま読める（server/routes/site.ts） */
  siteUrl: (id: string, path: string) => `/api/projects/${q(id)}/site/${path.split("/").map(q).join("/")}`,
  /** .gitignore で外した HTML のプレビュー用。読むための鍵を受け取って、URL を作る */
  ignoredSiteUrl: (id: string, path: string) =>
    request<{ key: string }>("GET", `/api/projects/${q(id)}/ignored-site?path=${q(path)}`).then(
      (r) => `/api/projects/${q(id)}/site-ignored/${r.key}/${path.split("/").map(q).join("/")}`,
    ),
  search: (id: string, s: SearchQuery) => {
    const p = new URLSearchParams({ q: s.q });
    if (s.caseSensitive) p.set("cs", "1");
    if (s.wholeWord) p.set("ww", "1");
    if (s.regex) p.set("re", "1");
    if (s.include) p.set("include", s.include);
    if (s.exclude) p.set("exclude", s.exclude);
    return request<SearchResult>("GET", `/api/projects/${q(id)}/search?${p}`);
  },

  threads: (id: string) => request<{ threads: Thread[] }>("GET", `/api/projects/${q(id)}/threads`).then((r) => r.threads),
  ask: (id: string, body: NewThreadBody) => request<{ thread: Thread }>("POST", `/api/projects/${q(id)}/threads`, body).then((r) => wrote(r.thread)),
  reply: (id: string, tid: string, body: ReplyBody) =>
    request<{ thread: Thread }>("POST", `/api/projects/${q(id)}/threads/${q(tid)}/replies`, body).then((r) => wrote(r.thread)),
  resolve: (id: string, tid: string, resolved: boolean) => request("PATCH", `/api/projects/${q(id)}/threads/${q(tid)}`, { resolved }),
  removeAllThreads: (id: string) => request("DELETE", `/api/projects/${q(id)}/threads`),
  removeThread: (id: string, tid: string) => request("DELETE", `/api/projects/${q(id)}/threads/${q(tid)}`),
  removeMessage: (id: string, tid: string, index: number) => request("DELETE", `/api/projects/${q(id)}/threads/${q(tid)}/messages/${index}`),
  notes: (id: string) => request<{ notes: Note[] }>("GET", `/api/projects/${q(id)}/notes`).then((r) => r.notes),
  addNote: (id: string, body: NewNoteBody) => request<{ note: Note }>("POST", `/api/projects/${q(id)}/notes`, body).then((r) => wrote(r.note)),
  updateNote: (id: string, nid: string, body: { text?: string; resolved?: boolean }) =>
    request<{ note: Note }>("PATCH", `/api/projects/${q(id)}/notes/${q(nid)}`, body).then((r) => r.note),
  removeNote: (id: string, nid: string) => request("DELETE", `/api/projects/${q(id)}/notes/${q(nid)}`),

  reads: (id: string) => request<{ reads: Reads }>("GET", `/api/projects/${q(id)}/reads`).then((r) => r.reads),
  clearReads: (id: string) => request<{ reads: Reads }>("DELETE", `/api/projects/${q(id)}/reads`).then((r) => r.reads),
  setRead: (id: string, path: string, read: boolean) =>
    request<{ reads: Reads }>("POST", `/api/projects/${q(id)}/reads`, { path, read }).then((r) => r.reads),

  ja: (id: string, path: string) => request<{ ja: JaState }>("GET", `/api/projects/${q(id)}/ja?path=${q(path)}`).then((r) => r.ja),
  jaBatch: (id: string) => request<JaBatchState>("GET", `/api/projects/${q(id)}/ja-batch`),
  startJaBatch: (id: string, mode: JaBatchMode, model: string, grain: JaGrain) => request<JaBatchState>("POST", `/api/projects/${q(id)}/ja-batch/start`, { mode, model, grain }),
  stopJaBatch: (id: string) => request<JaBatchState>("POST", `/api/projects/${q(id)}/ja-batch/stop`, {}),
  resetJaBatch: (id: string) => request<JaBatchState>("POST", `/api/projects/${q(id)}/ja-batch/reset`, {}),
  jaStates: (id: string) => request<{ states: JaStates }>("GET", `/api/projects/${q(id)}/ja-list`).then((r) => r.states),
  startJa: (id: string, path: string, grain: JaGrain, model: string) =>
    request<{ ja: JaState }>("POST", `/api/projects/${q(id)}/ja`, { path, grain, model }).then((r) => r.ja),
  removeJa: (id: string, path: string) => request("DELETE", `/api/projects/${q(id)}/ja?path=${q(path)}`),

  convert: (id: string, kind: ConvertKind, path: string) => request<ConvertState>("GET", `/api/projects/${q(id)}/convert?kind=${kind}&path=${q(path)}`),
  startConvert: (id: string, kind: ConvertKind, path: string, model: string) =>
    request<{ result: ConvertResult }>("POST", `/api/projects/${q(id)}/convert`, { kind, path, model }).then((r) => r.result),
  claudeUsage: () => request<{ usage: ClaudeUsage | null }>("GET", "/api/claude-usage"),
  convertRules: (kind: ConvertKind) => request<ConvertRules>("GET", `/api/convert-rules/${kind}`),
  saveConvertRules: (kind: ConvertKind, text: string) => request<ConvertRules>("POST", `/api/convert-rules/${kind}`, { text }),

  tours: (id: string) => request<{ tours: Tour[] }>("GET", `/api/projects/${q(id)}/tours`).then((r) => r.tours),
  /** ツアーのテーマの例（profile.json の tourIdeas） */
  tourIdeas: (id: string) => request<{ ideas?: string[] }>("GET", `/api/projects/${q(id)}/tours`).then((r) => r.ideas ?? []),
  saveBuiltTour: (id: string, body: { topic: string; title: string; overview: string; steps: TourStep[] }) =>
    request<{ tour: Tour }>("POST", `/api/projects/${q(id)}/tours/built`, body).then((r) => r.tour),
  startTour: (id: string, topic: string, model: string) =>
    request<{ tour: Tour }>("POST", `/api/projects/${q(id)}/tours`, { topic, model }).then((r) => r.tour),
  removeTour: (id: string, tid: string) => request("DELETE", `/api/projects/${q(id)}/tours/${q(tid)}`),

  usage: (id: string) => request<UsageResult>("GET", `/api/projects/${q(id)}/usage`),
  primer: (id: string) => request<{ categories: PrimerCategory[] }>("GET", `/api/projects/${q(id)}/primer`).then((r) => r.categories),
  glossary: (id: string) => request<GlossaryState>("GET", `/api/projects/${q(id)}/glossary`),
  addGlossary: (id: string, body: { term: string; aliases: string[]; desc: string }) =>
    request<{ entry: GlossaryEntry }>("POST", `/api/projects/${q(id)}/glossary`, body).then((r) => r.entry),
  generateGlossary: (id: string, model: string) => request<GlossaryState>("POST", `/api/projects/${q(id)}/glossary/generate`, { model }),
  updateGlossary: (id: string, gid: string, body: { term: string; aliases: string[]; desc: string }) =>
    request<{ entry: GlossaryEntry }>("PATCH", `/api/projects/${q(id)}/glossary/${q(gid)}`, body).then((r) => r.entry),
  removeGlossary: (id: string, gid: string) => request("DELETE", `/api/projects/${q(id)}/glossary/${q(gid)}`),

  nav: (id: string, kind: NavKind, path: string, line: number, col: number) =>
    request<NavResult>("GET", `/api/projects/${q(id)}/nav/${kind}?path=${q(path)}&line=${line}&col=${col}`),
  calls: (id: string, path: string, line: number, col: number, dir: CallDir) =>
    request<CallsResult>("GET", `/api/projects/${q(id)}/nav/calls?path=${q(path)}&line=${line}&col=${col}&dir=${dir}`),
  hover: (id: string, path: string, line: number, col: number) =>
    request<HoverResult>("GET", `/api/projects/${q(id)}/nav/hover?path=${q(path)}&line=${line}&col=${col}`),
  apiFeatures: (id: string) => request<{ features: FeatureInfo[] }>("GET", `/api/projects/${q(id)}/api-features`).then((r) => r.features),
  features: (id: string) => request<{ features: FeatureInfo[] }>("GET", `/api/projects/${q(id)}/features`).then((r) => r.features),
  signals: (id: string) => request<{ signals: SignalInfo[] }>("GET", `/api/projects/${q(id)}/signals`).then((r) => r.signals),
  mapGuide: (id: string) => request<{ guide: MapGuide; fixed: string[] }>("GET", `/api/projects/${q(id)}/map-guide`),
  flow: (id: string, start: string) => request<FlowResult>("GET", `/api/projects/${q(id)}/flow?start=${encodeURIComponent(start)}`),
  mapCheck: (id: string) => request<MapCheck>("GET", `/api/projects/${q(id)}/map-check`),
  mapFix: (id: string) => request<MapFixState>("GET", `/api/projects/${q(id)}/map-fix`),
  startMapFix: (id: string, model: string) => request<MapFixState>("POST", `/api/projects/${q(id)}/map-fix`, { model }),
  mapFixAct: (id: string, act: "apply" | "dismiss" | "revert", fid: string) => request<MapFixState>("POST", `/api/projects/${q(id)}/map-fix/${act}`, { id: fid }),
  profileDraft: (id: string) => request<ProfileDraftState>("GET", `/api/projects/${q(id)}/profile-draft`),
  startProfileDraft: (id: string, model: string) => request<ProfileDraftState>("POST", `/api/projects/${q(id)}/profile-draft`, { model }),
  applyProfileDraft: (id: string, keys: string[]) => request<ProfileDraftState>("POST", `/api/projects/${q(id)}/profile-draft/apply`, { keys }),
  dismissProfileDraft: (id: string) => request<ProfileDraftState>("POST", `/api/projects/${q(id)}/profile-draft/dismiss`, {}),
  mapData: (id: string) => request<MapData>("GET", `/api/projects/${q(id)}/map-data`),
  readers: (id: string) => request<ReadersResult>("GET", `/api/projects/${q(id)}/readers`),
  entryPaths: (id: string, path: string) => request<EntryPaths>("GET", `/api/projects/${q(id)}/entry-paths?path=${q(path)}`),
  layout: (id: string) => request<{ layout: Layout }>("GET", `/api/projects/${q(id)}/layout`).then((r) => r.layout),
  terminals: (id: string) => request<{ terminals: TerminalInfo[] }>("GET", `/api/projects/${q(id)}/terminals`).then((r) => r.terminals),
  openTerminal: (id: string, cols: number, rows: number) => request<{ terminal: TerminalInfo }>("POST", `/api/projects/${q(id)}/terminals`, { cols, rows }).then((r) => r.terminal),
  terminalsStreamUrl: (id: string) => `/api/projects/${q(id)}/terminals/stream`,
  terminalInput: (tid: string, data: string) => request("POST", `/api/terminals/${q(tid)}/input`, { data }),
  terminalResize: (tid: string, cols: number, rows: number) => request("POST", `/api/terminals/${q(tid)}/resize`, { cols, rows }),
  closeTerminal: (tid: string) => request("DELETE", `/api/terminals/${q(tid)}`),
  walk: (id: string, path: string) => request<WalkResult>("GET", `/api/projects/${q(id)}/walk?path=${q(path)}`),
  fileSummary: (id: string, path: string) => request<{ summary: FileSummary }>("GET", `/api/projects/${q(id)}/file-summary?path=${q(path)}`).then((r) => r.summary),
  related: (id: string, path: string) => request<RelatedDocs>("GET", `/api/projects/${q(id)}/related?path=${q(path)}`),
  symbols: (id: string, query: string) => request<SymbolResult>("GET", `/api/projects/${q(id)}/nav/symbols?q=${q(query)}`),

  refs: (id: string) => request<RefsResult>("GET", `/api/projects/${q(id)}/refs`),
  fetchRefs: (id: string) => request<FetchResult>("POST", `/api/projects/${q(id)}/refs/fetch`, {}),
  openCheckout: (id: string, body: OpenCheckoutBody) =>
    request<{ project: ProjectInfo }>("POST", `/api/projects/${q(id)}/checkouts`, body).then((r) => r.project),
  refreshCheckout: (id: string) => request<{ project: ProjectInfo; upToDate: boolean }>("POST", `/api/projects/${q(id)}/checkout/refresh`, {}),
  removeCheckout: (id: string, purge: boolean) => request("DELETE", `/api/projects/${q(id)}/checkout${purge ? "?purge=1" : ""}`),
  changes: (id: string) => request<{ changes: ChangesResult | null }>("GET", `/api/projects/${q(id)}/changes`).then((r) => r.changes),
  fileDiff: (id: string, path: string) => request<{ diff: FileDiff }>("GET", `/api/projects/${q(id)}/changes/file?path=${q(path)}`).then((r) => r.diff),
  branch: (id: string) => request<{ branch: string | null }>("GET", `/api/projects/${q(id)}/branch`),
  changeSymbols: (id: string) => request<{ files: Record<string, { items: { change: "add" | "mod" | "del"; text: string }[]; more: number }> }>("GET", `/api/projects/${q(id)}/changes/symbols`),
  oldText: (id: string, path: string) => request<FileText>("GET", `/api/projects/${q(id)}/changes/old?path=${q(path)}`),
  // 「Git」タブ。paths か all: true
  gitStatus: (id: string) => request<{ git: GitStatus }>("GET", `/api/projects/${q(id)}/git/status`).then((r) => r.git),
  gitDiff: (id: string, path: string, staged: boolean) => request<{ diff: GitDiff }>("GET", `/api/projects/${q(id)}/git/diff?path=${q(path)}&staged=${staged ? 1 : 0}`).then((r) => r.diff),
  gitStage: (id: string, what: { paths: string[] } | { all: true }) => request("POST", `/api/projects/${q(id)}/git/stage`, what),
  gitUnstage: (id: string, what: { paths: string[] } | { all: true }) => request("POST", `/api/projects/${q(id)}/git/unstage`, what),
  gitCommit: (id: string, message: string) => request<{ sha: string }>("POST", `/api/projects/${q(id)}/git/commit`, { message }),
  gitPushPlan: (id: string) => request<{ plan: PushPlan }>("GET", `/api/projects/${q(id)}/git/push-plan`).then((r) => r.plan),
  gitPush: (id: string, plan: PushPlan) => request("POST", `/api/projects/${q(id)}/git/push`, { remote: plan.remote, branch: plan.branch, head: plan.head }),
  gitFetch: (id: string) => request("POST", `/api/projects/${q(id)}/git/fetch`, {}),
  gitPull: (id: string) => request<{ count: number }>("POST", `/api/projects/${q(id)}/git/pull`, {}),
  gitMessage: (id: string, model: string) => request<{ message: string }>("POST", `/api/projects/${q(id)}/git/message`, { model }).then((r) => r.message),
  changeSummary: (id: string) => request<{ summary: ChangeSummary }>("GET", `/api/projects/${q(id)}/changes/summary`).then((r) => r.summary),
  startChangeSummary: (id: string, model: string) =>
    request<{ summary: ChangeSummary }>("POST", `/api/projects/${q(id)}/changes/summary`, { model }).then((r) => r.summary),
  review: (id: string, refresh: boolean) => request<ReviewComments>("GET", `/api/projects/${q(id)}/review${refresh ? "?refresh=1" : ""}`),

  eventsUrl: (id: string) => `/api/projects/${q(id)}/events`,
};
