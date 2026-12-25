// サーバーと画面の両方で使う型。API の形はここで決める。
// 画面からも読むので、Node の機能には依存しない。
import type { OutlineDecl } from "./syntax/outline.ts";


/** 開いたことのあるフォルダ（プロジェクト） */
export type ProjectInfo = {
  id: string;
  name: string;
  root: string;
  isGit: boolean;
  lastOpenedAt: string;
  /** MR・ブランチを取り出したものなら、元のプロジェクトの id */
  parentId?: string;
  /** MR・ブランチを取り出したものなら、その中身 */
  checkout?: CheckoutInfo;
  /** 取り出したフォルダを消してあり、データだけ残っているなら true（一覧のときだけ付ける） */
  missing?: boolean;
};

// ---- ブランチ・PR/MR（第3段） ----

/** GitHub（gh）か GitLab（glab）か */
export type HostKind = "github" | "gitlab";

/** PR（GitHub）・MR（GitLab）。画面では「レビューの依頼」をまとめてこう呼ぶ */
export type ReviewRequest = {
  number: number;
  title: string;
  author: string;
  state: "open" | "merged" | "closed";
  source: string;
  target: string;
  url: string;
  updatedAt: string;
  /** merge した日時（merge 済みのとき） */
  mergedAt?: string;
  draft?: boolean;
};

export type BranchRef = { name: string; remote: boolean; date: string; author: string; subject: string };

/** 「最新を取ってくる」（git fetch）の結果。origin のブランチの、取ってくる前と後の違い */
export type FetchResult = { upToDate: boolean; updated: string[]; added: string[]; removed: string[] };

export type RefsResult = {
  host: HostKind | null;
  /** PR・MR の番号の書き方（#12 か !12） */
  mark: "#" | "!";
  hostError?: string;
  open: ReviewRequest[];
  merged: ReviewRequest[];
  branches: BranchRef[];
  /** 今のフォルダのブランチ */
  current: string | null;
  /** 手元の既定のブランチ（develop など）と origin のもののずれ。手元が古ければ知らせる */
  /** 比べる元のブランチの名前（origin/ を除いたもの。一覧には出さず「…（手元のフォルダ）に戻る」にまとめる） */
  base?: string;
  defaultBranch?: { name: string; behind: number; ahead: number };
  /** 取り出してある MR・ブランチ */
  children: ProjectInfo[];
};

/** MR・ブランチを取り出すときの本文 */
export type OpenCheckoutBody = { kind: "request"; number: number } | { kind: "branch"; name: string };

export type CheckoutInfo = {
  kind: "request" | "branch";
  /** フォルダとデータの名前（mr-62・pr-12・branch-feat-x） */
  key: string;
  /** 画面に出す名前（!62・#12・ブランチ名） */
  label: string;
  host?: HostKind;
  number?: number;
  title?: string;
  author?: string;
  description?: string;
  url?: string;
  state?: ReviewRequest["state"];
  mergedAt?: string;
  source?: string;
  target?: string;
  /** 比べる元のコミット */
  baseSha: string;
  /** 比べる元の名前（origin/develop と分かれた所 など） */
  baseLabel: string;
  headSha: string;
  fetchedAt: string;
};

export type ChangedFile = {
  path: string;
  oldPath?: string;
  status: "added" | "modified" | "deleted" | "renamed";
  added: number;
  removed: number;
  binary?: boolean;
};

/** 「Git」タブの 1 行。同じファイルが、ステージ済みと変更の両方に出ることがある */
export type GitFile = {
  path: string;
  oldPath?: string;
  status: ChangedFile["status"];
  staged: boolean;
  untracked?: boolean;
  /** 秘匿ファイル（.env など）。中身は見せず、「全部」ではステージに入れない */
  secret?: boolean;
  added?: number;
  removed?: number;
};
export type GitStatus = {
  /** 使えないわけ（取り出したもの・git でないフォルダなど）。使えるなら無い */
  reason?: string;
  /** ブランチに居なければ null */
  branch: string | null;
  head: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  files: GitFile[];
  /** files は多すぎると途中までなので、全部の数 */
  total: { staged: number; work: number };
  conflicts: string[];
  /** 途中の作業（merge・rebase など） */
  operation?: string;
  /** まだ送っていないコミットか、送り先に無いブランチがある */
  canPush: boolean;
};
export type GitDiff = Partial<Omit<GitFile, "path" | "staged">> & {
  path: string;
  staged: boolean;
  /** もう差分が無い（コミットした・ステージを変えたなど） */
  gone?: boolean;
  binary: boolean;
  truncated?: boolean;
  /** hunks が、ファイルの全部の行を 1 つにまとめたものか（変わっていない所をたたむ・開くのは画面の側）。長すぎるファイルは、変わった所の前後だけ */
  whole?: boolean;
  /** lines は先頭の 1 字が、変わらない行（空白）・足した行（+）・消した行（-）・注（\\） */
  hunks: { oldStart: number; newStart: number; title: string; lines: string[] }[];
};
export type PushPlan = {
  remote: string;
  branch: string;
  head: string;
  /** 送り先に、まだこのブランチが無い */
  fresh: boolean;
  /** みんなで使うブランチ（develop・main・master） */
  shared: boolean;
  count: number;
  /** 新しいものから 50 個まで */
  commits: CommitInfo[];
};

export type CommitInfo = { sha: string; subject: string; author: string; date: string };

export type ChangesResult = {
  baseSha: string;
  baseLabel: string;
  headSha: string;
  files: ChangedFile[];
  commits: CommitInfo[];
  /** コミットしていない変更（git で管理しているファイル）の数。差分には含める */
  dirty: number;
  /** 今のブランチの名前（取り出したものでないとき。Claude に「手元のブランチ X」と伝える） */
  branch?: string;
};

/** 1 つのファイルの差分。行は変わったあとのファイルの行番号（1 から） */
export type FileDiff = {
  path: string;
  status: ChangedFile["status"];
  /** 足した・変えた行 */
  added: number[];
  /**
   * 消した行。after の行の後ろ（0 ならファイルの先頭）に出す。
   * replacedBy は、同じかたまりで代わりに足した行（start から count 行）。行の中の差分（単語の単位）を出すのに使う
   */
  removed: { after: number; lines: string[]; replacedBy?: { start: number; count: number } }[];
};

export type ReviewNote = { author: string; at: string; body: string };

/** PR・MR に付いたコメントのスレッド */
export type ReviewThread = {
  id: string;
  resolvable: boolean;
  resolved: boolean;
  notes: ReviewNote[];
  /** 行への指摘なら、その場所。side が old なら変わる前の行 */
  path?: string;
  line?: number;
  side?: "new" | "old";
  /** 書いたあとにコードが変わり、今の行が分からないもの */
  outdated?: boolean;
  /** 何行かへの指摘なら、はじめの行（line と同じ数え方） */
  startLine?: number;
  /** 今の行が分からない指摘（outdated・消した行）を、コードの中で出す場所のめやす（今の行） */
  near?: number;
  /** 消した行への指摘の、差分の中での場所。after の行の後ろに出る消した行の、index 番目（0 から） */
  removed?: { after: number; index: number };
  /** 指摘した時点の、その行のコード（分かるときだけ） */
  snippet?: string;
  /** 前後の行も入れたコード。今の行が分かれば今のコード、分からなければ（outdated・消した行）指摘した時点のコード。start は lines の最初の行番号、from〜to が指摘の付いた行 */
  excerpt?: { start: number; lines: string[]; from: number; to: number };
  /** コードが動いたので付け直したとき、書いたときの行 */
  movedFrom?: number;
  url: string;
};

/**
 * Claude が作った、変更のまとめ。作ったときの baseSha・headSha と今のものが違えば stale（古い）
 */
export type ChangeSummary = {
  status: "none" | "pending" | "done" | "error";
  baseSha?: string;
  headSha?: string;
  /** 作ったときの差分の文のハッシュ。コミットしていない変更で差分が変わったことも分かるように */
  patchKey?: string;
  stale?: boolean;
  model?: string;
  at?: string;
  error?: string;
  /** 何をする変更か（Markdown） */
  overview?: string;
  /** 主な変更 */
  points?: string[];
  /** 読む順番。変わったファイルだけ */
  readingOrder?: { path: string; why: string }[];
  /** 気をつける所・わかりにくい所 */
  cautions?: string[];
};

/** fetchedAt が空なら、まだ一度も読めていない */
export type ReviewComments = { threads: ReviewThread[]; fetchedAt: string; url: string; error?: string };

/** フォルダを選ぶ画面で出す、1 つのフォルダ */
export type DirEntry = { name: string; path: string; isGit: boolean };

export type BrowseResult = { path: string; parent: string | null; dirs: DirEntry[] };

export type FileText = { path: string; text: string };

export type Role = "user" | "claude";

export type Message = {
  role: Role;
  text: string;
  at: string;
  model?: string;
  length?: string;
};

export type AnchorState = "ok" | "moved" | "outdated";

/**
 * 行に付くもの（質問・メモ）の共通の形。
 * snippet は付けたときのコード。コードが変わったあとに、行を付け直す手がかりにする
 */
export type Anchored = {
  path?: string;
  startLine?: number;
  endLine?: number;
  snippet?: string;
  anchor?: { state: AnchorState; from?: { path: string; start: number; end: number } };
};

/**
 * 質問のスレッド。
 * - path が無ければフォルダ全体への質問
 * - startLine が無ければファイル全体への質問
 */
/** 画面の一部への質問。home: 全体への質問の画面（ツアー・用語集・早見表）、changes: 変更の画面、map: 地図の画面（設計・機能の地図・処理の流れ） */
export type ThreadPage = "home" | "changes" | "map";

export type Thread = Anchored & {
  /** 画面の一部への質問なら、その画面。path は無い */
  page?: ThreadPage;
  /** 画面のどの部分か（見出し）。中身は snippet に入れる */
  secLabel?: string;
  /** 画面の段落などへの質問なら、その部分の目印（タグと文の頭）。描き直しても、同じ目印の部分の下に出す */
  sec?: string;
  /** どの画面か（home は出している切り替え、changes は表示、map は地図の URL の map=）。sec を探す範囲 */
  ref?: string;
  /** 変更の画面で、どの変わったファイルについてか */
  file?: string;
  /** PR/MR の指摘への質問なら、その指摘（ReviewThread の id）。その指摘の下に出す */
  review?: string;
  /** PDF への質問で、ページを決めたときのページ（1 から） */
  pdfPage?: number;
  /** PDF の文字を選んで聞いたときの、選んだ文（質問を押したとき、そこへ移って色を付けるため） */
  pdfText?: string;
  id: string;
  createdAt: string;
  messages: Message[];
  status: "pending" | "done" | "error";
  error?: string;
  sessionId?: string;
  model?: string;
  startedAt?: string;
  resolved?: string;
};

export type AnswerLength = "short" | "normal" | "detail";

export type NewThreadBody = {
  question: string;
  page?: ThreadPage;
  secLabel?: string;
  sec?: string;
  ref?: string;
  /** 画面に出ている、その部分の文 */
  secText?: string;
  file?: string;
  review?: string;
  path?: string;
  startLine?: number;
  endLine?: number;
  /** PDF への質問で、ページを決めたときのページ（1 から） */
  pdfPage?: number;
  /** PDF の文字を選んで聞いたときの、選んだ文（質問を押したとき、そこへ移って色を付けるため） */
  pdfText?: string;
  model?: string;
  length?: AnswerLength;
};

/** 自分用のメモ。ファイルの行（範囲）に付ける */
export type Note = Anchored & {
  id: string;
  path: string;
  startLine: number;
  endLine: number;
  text: string;
  createdAt: string;
  updatedAt?: string;
  resolved?: string;
};

export type NewNoteBody = { path: string; startLine: number; endLine?: number; text: string };

/** 読んだ記録。パス → 読んだ日時 */
export type Reads = Record<string, string>;

/** 日本語訳の 1 つのまとまり。start〜end 行の説明 */
export type JaBlock = { start: number; end: number; ja: string };

export type JaGrain = "fine" | "normal";

/** ファイルごとの日本語訳の状態（ツリーの印）。訳を作ったことの無いファイルは入らない */
export type JaStates = Record<string, "done" | "stale" | "pending" | "error">;

/** あるファイルの日本語訳の状態 */
export type JaState = {
  status: "none" | "pending" | "done" | "error";
  /** 訳したときのファイルの中身と今の中身が違えば true */
  stale?: boolean;
  grain?: JaGrain;
  model?: string;
  at?: string;
  progress?: string;
  error?: string;
  blocks?: JaBlock[];
};

export type TourStep = { path: string; startLine: number; endLine: number; title: string; explanation: string };

export type Tour = {
  id: string;
  topic: string;
  status: "pending" | "done" | "error";
  createdAt: string;
  model?: string;
  title?: string;
  overview?: string;
  steps?: TourStep[];
  error?: string;
  /** profile.json に書いたツアー（画面からは消せない） */
  source?: "profile";
};

export type GlossaryEntry = {
  id: string;
  term: string;
  aliases: string[];
  desc: string;
  /** auto: Claude が集めた、manual: 手で足した、profile: プロファイルに書いた（画面からは消せない） */
  source: "auto" | "manual" | "profile";
};

export type GlossaryState = { entries: GlossaryEntry[]; job?: { status: "pending" | "done" | "error"; added?: number; error?: string } };

export type ReplyBody = { question: string; model?: string; length?: AnswerLength };

export type ModelOption = { id: string; label: string };

export type SearchQuery = {
  q: string;
  caseSensitive?: boolean;
  wholeWord?: boolean;
  regex?: boolean;
  /** 対象のパス（例: src/**, *.ts）。カンマで区切る */
  include?: string;
  /** 除くパス（例: *.test.ts, docs/**） */
  exclude?: string;
};

export type SearchHit = { path: string; line: number; text: string };

export type SearchResult = { hits: SearchHit[]; truncated: boolean };

/** サーバーから SSE で届く知らせ */
/** Claude の使用量の枠 1 つ。utilization は 0〜1、resetsAt はリセットの時刻（秒） */
export type UsageWindow = { utilization: number; resetsAt: number };
export type ClaudeUsage = { fiveHour: UsageWindow | null; sevenDay: UsageWindow | null; at: string };

/** まとめて日本語化の向き。missing: 訳の無いもの、stale: 訳の古いもの、changed: 比べる元から変わったもの */
export type JaBatchMode = "missing" | "stale" | "changed";
export type JaBatchState = {
  status: "idle" | "running" | "stopping" | "stopped" | "paused" | "done";
  mode: JaBatchMode;
  /** 訳しているファイル */
  current: string | null;
  /** この回で訳し終えた数（始めるたびに 0 から数える） */
  done: number;
  /** この回で失敗した数 */
  errors?: number;
  /** 止まったわけ */
  reason?: string;
  /** 使用量で止まったとき、枠が戻る時刻（秒） */
  resetsAt?: number;
  model?: string;
  /** 訳の細かさ */
  grain?: JaGrain;
  /** 最後に失敗したファイルとわけ */
  lastError?: string;
  /** 失敗した回数（2 回で自動では訳さない） */
  failed: Record<string, number>;
  /** 訳さずに飛ばしたファイルと、そのわけ */
  skipped: Record<string, string>;
  modes: JaBatchMode[];
  counts: Partial<Record<JaBatchMode, number>>;
  remaining: number;
  next: string | null;
  usage: ClaudeUsage | null;
  over: { label: string; utilization: number; resetsAt: number }[];
  limit: number;
};

export type ServerEvent =
  | { type: "threads-changed" }
  | { type: "notes-changed" }
  | { type: "reads-changed" }
  | { type: "ja-changed"; path: string }
  | { type: "tours-changed" }
  | { type: "convert-changed"; path: string }
  | { type: "glossary-changed" }
  | { type: "map-fix-changed" }
  | { type: "profile-draft-changed" }
  | { type: "summary-changed" }
  | { type: "ja-batch-changed" }
  | { type: "live"; id: string; text: string; activity: string }
  /** paths: 変わったファイル。多すぎるときは無い（どれが変わったか分からない） */
  | { type: "files-changed"; paths?: string[] }
  /** ステージ・コミット・ブランチが変わった */
  | { type: "git-changed" };

// ---- コードの変換（TypeScript → JavaScript・やさしい書き方） ----

/** js: TypeScript を JavaScript に（AI なし）。easy: 難しい書き方を基礎の文法に（Claude）。both: JavaScript にしてから、やさしい書き方に */
export type ConvertKind = "js" | "easy" | "both";

export type ConvertResult = {
  kind: ConvertKind;
  path: string;
  status: "pending" | "done" | "error";
  /** 書き直したコード */
  code?: string;
  /** 変えたところ（Markdown） */
  notes?: string;
  error?: string;
  createdAt: string;
  model: string;
  /** 作ったときの、元のファイルとルールのハッシュ（古くなったかを見るため） */
  sourceHash: string;
  rulesHash: string;
};

export type ConvertState = {
  result: ConvertResult | null;
  /** 作ったあとに、元のファイルが変わった */
  sourceChanged: boolean;
  /** 作ったあとに、ルール（md）が変わった */
  rulesChanged: boolean;
};

/** フォルダのデータを消す前に見せる、消えるものの数 */
export type ProjectDataSummary = {
  id: string;
  name: string;
  /** 見ているフォルダの場所。一覧から外したフォルダは分からないので、空 */
  root: string;
  threads: number;
  notes: number;
  /** 日本語訳を付けたファイルの数 */
  jaFiles: number;
  tours: number;
  glossary: number;
  /** 取り出した PR/MR・ブランチの数 */
  checkouts: number;
  /** 保存データの大きさ（取り出したフォルダも含む） */
  bytes: number;
};

export type ConvertRules = {
  kind: ConvertKind;
  text: string;
  /** ルールの md の場所（エディタで直すため） */
  file: string;
};

// ---- コードの移動（定義へ移動・参照・ホバー・名前で探す） ----

/** 定義や参照の場所。行と桁は 1 から数える（桁は UTF-16 の文字数） */
export type NavLocation = {
  /** フォルダのルートからのパス。フォルダの外なら、見せるための名前（lib.es5.d.ts など） */
  path: string;
  /** このアプリで開けるファイルなら true */
  inProject: boolean;
  line: number;
  col: number;
  endLine: number;
  /** その行の中身（参照の一覧に出す） */
  text?: string;
  /** 開けないファイルのときの、定義のまわりの数行 */
  snippet?: string;
};

/** lsp: 言語サーバーで調べた。text: 言語サーバーが無いので、文字の検索で代わりに探した */
export type NavBy = "lsp" | "text";

export type NavResult = { by: NavBy; word: string; locations: NavLocation[]; error?: string };

/** ホバーの「部品の出どころ（DI）」。コンストラクターで受け取る部品が、どこから来て、実際には何が動くか */
export type DiInfo = {
  /** 受け取るクラスと、引数の名前 */
  cls: string;
  param: string;
  /** Pick<I, "a" | "b"> で絞ったメソッド（a・b） */
  picked: string;
  /** Record<K, I> の K */
  keyed: string;
  type: { kind: "class" | "interface" | "type"; name: string; path: string; line: number } | { kind: "other"; name: string } | null;
  /** 実際に動くクラス（interface の実装。クラスならそのもの） */
  impls: { name: string; path: string; line: number }[];
  /** new して渡している所（テストを除く） */
  sites: { path: string; line: number; text: string }[];
  /** テストで new している数 */
  testSites: number;
};

export type HoverResult = { by: NavBy; text: string; di?: DiInfo };

/** 呼び出し階層の 1 つ（関数・メソッドなど）。line・col は名前の位置（1 から） */
export type CallNode = { name: string; kind: string; detail: string; path: string; inProject: boolean; line: number; col: number };
/** in: このものを呼んでいる所（呼び出し元）、out: このものが呼んでいる所（呼び出し先） */
export type CallDir = "in" | "out";
/** sites: 呼んでいる行（in なら相手のファイル、out ならこのもののファイルの行） */
export type CallsResult = { root: CallNode | null; items: (CallNode & { sites: { path: string; line: number }[] })[]; error?: string };

/** 関係する文書。code は、文書を開いているときの、その文書に出てくるファイル・フォルダ */
export type RelatedDocs = {
  docs: { path: string; title: string; score: number; reasons: string[] }[];
  code: { path: string; dir: boolean }[];
};

export type SymbolHit = { name: string; kind: string; container?: string; path: string; line: number; col: number };

export type SymbolResult = { by: NavBy[]; symbols: SymbolHit[] };

/** 行の変更履歴（git blame）。まだコミットしていない行は uncommitted */
export type BlameInfo = {
  uncommitted?: boolean;
  error?: string;
  hash?: string;
  author?: string;
  date?: string;
  subject?: string;
  body?: string;
  /** このファイルが変わった回数 */
  fileCommits?: number;
};

// ---- このファイル（第5段の 1） ----

/** 「使っているもの」の、見ているフォルダの中のファイル */
export type UsedFile = {
  path: string;
  names: string[];
  /** 型としてしか使っていない名前 */
  typeNames: string[];
  /** 型だけでも、受け取ってメソッドを呼ぶ部品（クラス・メソッドのある interface）の名前 */
  parts?: string[];
  /** follow: 値として使う（追う価値あり）。type: 型だけ。tool: lib・utils などの道具 */
  group: "follow" | "type" | "tool";
  line: number;
};

export type UsedLib = { name: string; desc: string; names: string[]; line: number };

export type FileSummary = {
  path: string;
  /** ts: JS・TS を読んだ。plain: それ以外（先頭のコメントと目次だけ） */
  kind: "ts" | "plain";
  comment: string;
  commentLine: number;
  commentOf: string;
  lines: number;
  /** JS・TS 以外の目次（見出し・いちばん外側のキーなど） */
  outline?: { label: string; line: number; depth: number }[];
  main?: { kind: string; name: string; line: number } | null;
  decls?: OutlineDecl[];
  moreDecls?: number;
  uses?: { files: UsedFile[]; libs: UsedLib[] };
  /** import の行と仕分け（コードの行に色を付ける） */
  importLines?: { from: number; to: number; group: UsedFile["group"] | "lib" }[];
  /** このファイルを import しているファイル */
  usedBy: string[];
  moreUsedBy: number;
  /** このファイルのテスト（名前が対になるもの・このファイルを import しているテスト） */
  tests: string[];
  /** テストのファイルなら、その本体 */
  testOf: string[];
  /** このファイルの interface を実装（implements）したクラスのファイル */
  impls: string[];
  /** このファイルのクラスが実装している interface のファイル */
  ifaceOf: string[];
};

/** 機能（profile の features の決まりで、入口のファイルから import をたどって集めたファイル） */
export type FeatureInfo = {
  /** kind:name */
  id: string;
  kind: string;
  /** 種類の名前（「api の機能」など） */
  kindLabel: string;
  /** 種類の説明（どこから、どちらへたどって集めたか） */
  kindDesc: string;
  name: string;
  files: string[];
  /** 読む順。sec は区切り（置き場所の名前。テストは最後に「実例」） */
  order: { path: string; sec: string }[];
  /** 組み立て役が、この機能の入口に、ほかから import でつながらないファイルをつないでいる所 */
  handoffs?: Handoff[];
  /** 画面: 呼んでいる URL と、それを受ける機能（api など）の id */
  /** 呼ぶ URL（画面・機能）。feature: 受ける機能（自分でなければ）。file: 受けるファイル */
  calls?: { method: string; url: string; kind?: string; feature?: string; file?: string }[];
  /** テーブル: 説明・読み書きしている所（メソッドごと）・使う機能・出てくる画面（機能の id） */
  table?: { comment: string; users: { path: string; ops: string[]; methods: { name: string; line: number; ops: string[] }[] }[]; feats: string[]; screens: string[] };
  /** 起動の入口: 動かすコマンド・起動の流れ（入口と組み立て役。role は役目）・登録する URL（feature はそれを受ける機能の id） */
  /** mounts: 登録する URL（app.route）と画面（screen: true。画面の一覧のファイルから） */
  start?: { hows: EntryHow[]; chain: { path: string; role?: string }[]; mounts: (RouteMount & { feature?: string; screen?: boolean })[] };
};

/**
 * 組み立て役がつなぐ所。どの機能にも入らないファイル（from。きっかけを受け取る service など）を、
 * 組み立て役（via）の line 行目の文で、機能の入口のファイル（to）に渡している。calls はその文で呼んでいるメソッド
 */
export type Handoff = { via: string; line: number; from: string; to: string[]; calls: string[] };

/** 地図のもと: 機能に入っているファイルどうしのつながり・テーブルを使うファイル・起動の入口のコマンド */
export type MapData = {
  /** [使う側, 使われる側, つながり方]。impl は [interface, 実装] */
  edges: [string, string, "import" | "type" | "impl"][];
  /** [ファイル, テーブルの名前, 読み書き（読む・足す・書き換える・消す。分からなければ空）] */
  tableUses: [string, string, string[]?][];
  /** 起動の入口と、動かすコマンド */
  starts: { path: string; hows: EntryHow[] }[];
};

/** 入口のファイルを動かすもの（package.json の scripts・Dockerfile の CMD など）と、その書いてある場所 */
/** ターミナル（画面の下の欄）。exited: 終わったときの終了コード */
export type TerminalInfo = { id: string; project: string; cwd: string; title: string; exited?: number };
/** 「たどる」の進める先。at: 今のファイルで使っている行。line: 行き先の定義の行 */
export type WalkNext = { path: string; how: string; label: string; at?: number; line?: number };
export type WalkResult = { nexts: WalkNext[]; more: WalkNext[] };
export type EntryHow = { label: string; file: string; line: number };
/** 入口（起動の入口、または profile の entries に合うファイル） */
export type EntryInfo = { path: string; kind: string; kindLabel: string; hows: EntryHow[] };
/** 入口からの道の 1 段。via: 前の段からのつながり方。calls: 前の段が、この段から使っている関数など */
export type EntryStep = {
  path: string;
  via: "import" | "type" | "impl" | null;
  /** call: 前の段が呼んでいる（関数()・new）。false は呼ばずに値として使っている */
  calls: { name: string; line: number; call?: boolean }[];
};
export type EntryPaths = {
  /** このファイルが入口なら、その入口 */
  entry: EntryInfo | null;
  /** 入口から、このファイルまでの道（近い順に 3 本まで） */
  /** alts: 同じ入口から、別のファイルを通って届く道（近い順に 2 本まで） */
  paths: { entry: EntryInfo; steps: EntryStep[]; alts?: EntryStep[][] }[];
  /** 層のつながり（profile の layers の順。近いファイルを、使う側・使うものに分けて） */
  layerChain: { name: string; color: string; desc: string; here: boolean; items: { path: string; dir: "up" | "down"; role?: string }[] }[];
  /** 今のファイルの役目の印（interface（約束）・実装・ルートの定義） */
  hereRole?: string;
  /** 部品を組み立てているファイル（profile の assembly に合うもので、このあたりのファイルを import しているもの） */
  assembly?: string[];
};

/** URL の入口（ルート）。読み手（Hono・Express の書き方）で読む */
export type RouteInfo = {
  method: string;
  url: string;
  /** SSE・WebSocket など */
  kind: string;
  desc: string;
  descFrom: string;
  file: string;
  line: number;
  /** 呼んでいる service（〇〇Service.〇〇( の形） */
  service: { name: string; path: string; line: number } | null;
  /** 受け取る入力（validator("json", xSchema) の形。where: json・query・param・header・form） */
  inputs?: { where: string; schema: string }[];
  /** 返す状態（コードに書いてある数。200 は書いていなくても） */
  statuses?: number[];
};
export type TableColumn = { name: string; column: string; type: string; pk: boolean; notNull: boolean; unique?: boolean; hasDefault?: boolean; ref: { table: string; col: string } | null; comment: string; line: number };
export type TableInfo = { name: string; var: string; file: string; line: number; comment: string; columns: TableColumn[] };
/** 画面（ファイルの場所で URL が決まるルーター） */
export type ScreenInfo = { url: string; file: string; comment: string; layout: boolean };
/** 画面が呼んでいる URL */
export type ScreenCall = { method: string; url: string; from: string };
/** 列挙型（決まった値だけを入れられる型。pgEnum・Prisma の enum） */
export type EnumInfo = { name: string; values: string[]; file: string; line: number };
export type ReadersResult = { routes: RouteInfo[]; tables: TableInfo[]; enums?: EnumInfo[]; screens: ScreenInfo[]; calls: Record<string, ScreenCall[]>; mounts?: RouteMount[]; notes: string[] };
/** ルートのファイルを、接頭辞の URL で登録している所（app.route("/x", routes) など）。at の line 行目で、file を prefix に登録する */
export type RouteMount = { at: string; line: number; prefix: string; file: string };

/** データの流れの、送る・受け取る書き方のある所 */
export type SignalSite = { file: string; line: number; text: string };
/** データの流れ（import の外のつながり）。同じ名前で結ばれた送る側と受け取る側 */
export type SignalInfo = {
  /** kind:name */
  id: string;
  kind: string;
  kindLabel: string;
  name: string;
  label: string;
  /** 送る書き方のある所・受け取る書き方のある所 */
  sends: SignalSite[];
  receives: SignalSite[];
  /** 送る側・受け取る側（profile の upTo があれば、そこまでさかのぼったファイル。無ければ書き方のあるファイル） */
  senders: string[];
  receivers: string[];
};

/** 設計の、今のコードから取ってくる抜粋（find の文字を含む最初の行から。block があれば、そのカッコの組の終わりまで、無ければ lines 行） */
export type MapPiece = { path: string; find: string; block?: "{" | "(" | "["; lines?: number };
/** 設計の章（profile の map.sections）。文は Markdown */
export type MapSection = {
  title: string;
  one?: string;
  like?: string;
  body?: string;
  without?: string;
  rules?: string;
  mistakes?: string;
  examples?: { label: string; pieces: MapPiece[] }[];
  images?: { path: string; caption?: string }[];
  links?: { path: string; find?: string; label: string }[];
};
/** 設計のページの、profile に書いたもの */
export type MapGuide = {
  /** 説明が古くなっていないかを比べる元（ブランチなど）。無ければ既定のブランチ（origin/HEAD・develop・main・master） */
  baseRef?: string;
  /** フォルダの役割の表がある文書（1 列目がパスの Markdown の表） */
  dirsDoc?: string;
  intro?: string;
  sections: MapSection[];
  /** 層の図（手で書く。列ごとに、箱の段と矢印を上から並べる） */
  diagram?: MapDiagram;
};

/** 層の図の箱。path はフォルダ（/ で終わる）かファイル。押すとそこを開く。core は中心の箱（紫の枠） */
export type MapDiagramBox = { name: string; desc?: string; path?: string; core?: boolean };
/** 層の図。rows は上から順に、箱の段（横に並べる）か矢印の文 */
export type MapDiagram = { columns: { title: string; note?: string; rows: ({ boxes: MapDiagramBox[] } | { arrow: string })[] }[]; note?: string };

/** 比べる元のコードと合わない所。section は章の番号（-1 は前書き） */
export type MapProblem = { section: number; kind: "file" | "find" | "name"; path?: string; find?: string; name?: string };
export type MapCheck = { at: string; ref: string; commit: string; problems: MapProblem[] } | { at: string; error: string };
export type MapFixProposal = { id: string; section: string; before: string; after: string; reason: string };
export type MapFixState = {
  /** 反映した直し。before は元の文（profile の文が変わったら、その直しは使わない） */
  overrides: Record<string, { text: string; before: string; reason: string; at: string }>;
  job?: { status: "pending" | "done" | "error"; error?: string; model?: string; at?: string; proposals: MapFixProposal[] };
};

/** 処理の流れの 1 つの関数（呼ばれる順の木） */
export type FlowStep = {
  name: string;
  path: string;
  line: number;
  endLine: number;
  /** 宣言の上のコメント */
  comment: string;
  /** 画面の入口の役（loader・component など） */
  role?: string;
  /** interface を通して呼んでいるとき、その interface（か型）の名前 */
  via?: string;
  /** 実装が何通りもある（どれが動くかは設定や状況で決まる） */
  choice?: number;
  /** 呼んでいる行（親のファイルの） */
  callLine?: number;
  /** 上で出たものと同じ（中は省略） */
  again?: boolean;
  /** この先は長いので省略 */
  cut?: boolean;
  async?: boolean;
  /** 読み書きするテーブル */
  db: { op: string; table: string; line: number }[];
  /** サーバーを呼ぶ所（画面のコード）。route はその処理の流れを開く鍵（"GET /users"） */
  apis: { method: string; url: string; line: number; route?: string }[];
  /** データの流れ（送る・受け取る） */
  signals: { id: string; label: string; side: "send" | "receive"; line: number }[];
  children: FlowStep[];
};
/** 処理の流れ。start は "GET /users" か "SCREEN /users" */
export type FlowResult = {
  start: string;
  route?: RouteInfo;
  screen?: ScreenInfo;
  root: FlowStep | null;
  /** 言語サーバーが無い・入口が見つからないなど */
  error?: string;
};

/** 前提知識の 1 つの項目。repo は「このリポジトリでは」の例（そのファイルの、find を含む行） */
export type PrimerItem = {
  id: string;
  term: string;
  en: string;
  one: string;
  /** くわしい説明。空行（\n\n）で段落を分ける */
  body: string;
  /** 短いコードの例 */
  code?: string;
  like?: string;
  see?: string[];
  /** 見出し以外の言い方（説明の中の言葉から、この項目へリンクするのに使う） */
  keys?: string[];
  repo?: { label: string; path: string; find?: string }[];
};
export type PrimerCategory = { id: string; title: string; lead: string; items: PrimerItem[] };

/** 使われている所の例 */
export type UsageExample = { path: string; line: number; text: string };
/** 組み込み・ライブラリの関数の 1 つ。guess: 名前だけで持ち主を決めたもの（同じ名前のほかのメソッドも入ることがある） */
export type ApiUse = {
  key: string;
  origin: string;
  originLabel: string;
  owner: string;
  name: string;
  /** よく書かれている形（z.object・.map・useState） */
  display: string;
  count: number;
  /** 日本語の説明（無ければ ""） */
  ja: string;
  guess?: boolean;
  examples: UsageExample[];
};
/** リポジトリの中での使われ方。syntax は早見表の項目（辞書のキー）ごと */
export type UsageResult = {
  syntax: Record<string, { total: number; examples: UsageExample[] }>;
  apis: ApiUse[];
  origins: { origin: string; label: string; desc: string; count: number }[];
};

/** profile.json に書くツアー。links の find は、開く行の目印（その文字を含む最初の行）。open は、ツアーで開くリンクの番号 */
export type ProfileTour = {
  title: string;
  desc?: string;
  overview?: string;
  steps: { title: string; desc: string; links: { path: string; find?: string; label: string }[]; open?: number }[];
};

/** profile.json の下書きの確かめ。level: ok（よい）・warn（合うものが無いなど）・error（正規表現が正しくないなど） */
export type ProfileCheck = { key: string; what: string; level: "ok" | "warn" | "error"; note: string };
/** 下書きを当てたら、機能・URL などがいくつになるか */
export type ProfilePreview = {
  features: { kindLabel: string; count: number; examples: string[]; big: string[] }[];
  routes: number;
  tables: number;
  screens: number;
  signals: { count: number; both: number };
  entries: { kindLabel: string; count: number }[];
  /** 置き場所（層）の無い、テストでないコードのファイル */
  noLayer: { count: number; examples: string[] };
};
export type ProfileDraftState = {
  /** profile.json の場所 */
  path: string;
  /** 今の profile.json（書いたまま） */
  current: Record<string, unknown>;
  job?: {
    status: "pending" | "done" | "error";
    model?: string;
    at?: string;
    error?: string;
    /** 下書き（項目ごと） */
    draft?: Record<string, unknown>;
    checks?: ProfileCheck[];
    preview?: ProfilePreview;
  };
};
