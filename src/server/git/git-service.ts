// 左の「Git」タブ: ステージに入れる・外す、コミット、push、pull（VS Code の「ソース管理」に当たるもの）。
// 見ているフォルダの git を書き換えるのは、ここだけ。守ること:
// - 取り出した PR/MR・ブランチ（ブランチから切り離してある）と、リポジトリの途中のフォルダでは使わない
// - 衝突している・merge などの途中なら、書き換えない（ターミナルでしてもらう）
// - push は強制しない。送り先は同じ名前のブランチだけ（origin/develop から作ったブランチを、develop に送らないように）。
//   画面で確かめた時点から先頭のコミットか送り先が変わっていたら、やめる
// - pull は、そのまま進められる（fast-forward）ときだけ
// - 秘匿ファイル（.env など）は中身を見せず、「全部」ではステージに入れない
import { existsSync, realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { GitDiff, GitStatus, PushPlan, ServerEvent } from "../../shared/types.ts";
import { parseLog, parseNumstat } from "../changes/diff-parse.ts";
import type { FileSource } from "../files/file-source.ts";
import { isSecretPath } from "../files/secrets.ts";
import { HttpError } from "../http/respond.ts";
import { currentBranch } from "./refs.ts";
import { git, type RunOptions } from "./run.ts";
import { parsePatch, parseStatus, type ParsedStatus } from "./status-parse.ts";

export type GitServiceDeps = { root: string; isGit: boolean; checkout: boolean; files: FileSource; emit: (e: ServerEvent) => void; onChanged: () => void };

/** 一覧に出すファイルの数。「全部」の操作は、出していない分にも効く */
const MAX_FILES = 1000;
const MAX_DIFF_LINES = 5000;
/** 1 回のコマンドに渡すパスの数（長すぎると起動できないため） */
const CHUNK = 200;
const NET_MS = 2 * 60_000;
/** コミットのときに動くフック（lint・テストなど）を待つ長さ */
const HOOK_MS = 10 * 60_000;
const SHARED = new Set(["develop", "main", "master"]);
/** 途中の作業の印（.git の中のファイル） → 名前 */
const OPS: [string, string][] = [
  ["MERGE_HEAD", "merge"],
  ["rebase-merge", "rebase"],
  ["rebase-apply", "rebase"],
  ["CHERRY_PICK_HEAD", "cherry-pick"],
  ["REVERT_HEAD", "revert"],
];

export function createGitService({ root, isGit, checkout, files, emit, onChanged }: GitServiceDeps) {
  /** パスの中の * などを、記号として扱わない */
  const g = (args: string[], opts?: RunOptions) => git(root, ["--literal-pathspecs", ...args], opts);
  const read = (args: string[]) => g(["--no-optional-locks", ...args]);
  const config = (key: string) => read(["config", "--get", key]).then((s) => s.trim(), () => "");

  /** 使えないわけ（使えるなら null） */
  async function unusable(): Promise<string | null> {
    if (!isGit) return "git のフォルダではありません";
    if (checkout) return "取り出した PR/MR・ブランチでは使えません。元のフォルダで開いてください";
    const top = (await read(["rev-parse", "--show-toplevel"])).trim();
    return realpathSync(top) === realpathSync(root) ? null : `リポジトリの途中のフォルダです。${top} を開くと使えます`;
  }
  const parsed = async (): Promise<ParsedStatus> => parseStatus(await read(["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"]));
  async function operation(): Promise<string | undefined> {
    const dir = (await read(["rev-parse", "--git-dir"])).trim();
    const abs = isAbsolute(dir) ? dir : join(root, dir);
    return OPS.find(([f]) => existsSync(join(abs, f)))?.[1];
  }

  async function status(): Promise<GitStatus> {
    const none = { branch: null, head: null, upstream: null, ahead: 0, behind: 0, files: [], total: { staged: 0, work: 0 }, conflicts: [], canPush: false };
    const reason = await unusable();
    if (reason) return { ...none, reason };
    const [s, op, staged, work, target] = await Promise.all([
      parsed(),
      operation(),
      read(["diff", "--cached", "--numstat", "-M", "-z"]).then(parseNumstat),
      read(["diff", "--numstat", "-z"]).then(parseNumstat),
      pushTarget(),
    ]);
    const list = s.files.map((f) => {
      const n = f.untracked ? undefined : (f.staged ? staged : work).get(f.path);
      return { ...f, ...(n ? { added: n.added, removed: n.removed } : {}), ...(isSecretPath(f.path) ? { secret: true } : {}) };
    });
    const pick = (st: boolean) => list.filter((f) => f.staged === st).sort((a, b) => a.path.localeCompare(b.path));
    return {
      ...s,
      files: [...pick(true).slice(0, MAX_FILES), ...pick(false).slice(0, MAX_FILES)],
      total: { staged: pick(true).length, work: pick(false).length },
      ...(op ? { operation: op } : {}),
      canPush: !!s.head && !!target && (target.fresh || (await countUnpushed(target)) > 0),
    };
  }

  /** 送り先。同じ名前の上流があればそこ、無ければ（か、名前が違えば）同じ名前で新しく作る */
  async function pushTarget(): Promise<{ remote: string; branch: string; fresh: boolean; setUpstream: boolean } | null> {
    const branch = await currentBranch(root);
    if (!branch) return null;
    const remotes = (await read(["remote"])).split("\n").filter(Boolean);
    const [up, merge] = await Promise.all([config(`branch.${branch}.remote`), config(`branch.${branch}.merge`)]);
    const remote = remotes.includes(up) ? up : remotes.includes("origin") ? "origin" : remotes[0];
    if (!remote) return null;
    const known = await read(["rev-parse", "-q", "--verify", `refs/remotes/${remote}/${branch}`]).then(() => true, () => false);
    return { remote, branch, fresh: !known, setUpstream: up !== remote || merge !== `refs/heads/${branch}` };
  }
  type Target = NonNullable<Awaited<ReturnType<typeof pushTarget>>>;
  const range = (t: Target) => (t.fresh ? ["HEAD", "--not", `--remotes=${t.remote}`] : [`refs/remotes/${t.remote}/${t.branch}..HEAD`]);
  const countUnpushed = async (t: Target) => Number((await read(["rev-list", "--count", ...range(t), "--"])).trim());

  /** 書き換えは 1 つずつ（git は同時に書き換えると失敗するため） */
  let last: Promise<unknown> = Promise.resolve();
  function exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const p = last.then(async () => {
      const reason = await unusable();
      if (reason) throw new HttpError(400, reason);
      try {
        return await fn();
      } finally {
        onChanged();
        emit({ type: "git-changed" });
      }
    });
    last = p.catch(() => {});
    return p;
  }
  const fail = (what: string) => (e: Error) => {
    throw new HttpError(409, `${what}\n${e.message}`);
  };
  async function ready(): Promise<ParsedStatus> {
    const [s, op] = await Promise.all([parsed(), operation()]);
    if (s.conflicts.length) throw new HttpError(409, `衝突しているファイルが ${s.conflicts.length} 個あります。ターミナルで直してください`);
    if (op) throw new HttpError(409, `${op} の途中です。ターミナルで終わらせてください`);
    return s;
  }

  /** 選んだファイル（paths が null なら全部）を、ステージに入れる・外す。一覧に無いパスは断る */
  const move = (paths: string[] | null, toStage: boolean) =>
    exclusive(async () => {
      const s = await parsed();
      const from = s.files.filter((f) => f.staged !== toStage);
      const targets = paths ? from.filter((f) => paths.includes(f.path)) : from.filter((f) => !toStage || !isSecretPath(f.path));
      if (paths && new Set(targets.map((f) => f.path)).size !== new Set(paths).size) throw new HttpError(409, "ファイルの状態が変わっています。一覧を見直してください");
      const each = async (cmd: string[], fs: typeof targets) => {
        const all = [...new Set(fs.flatMap((f) => (f.oldPath ? [f.oldPath, f.path] : [f.path])))];
        for (let i = 0; i < all.length; i += CHUNK) await g([...cmd, "--", ...all.slice(i, i + CHUNK)]).catch(fail(toStage ? "ステージに入れられませんでした" : "ステージから外せませんでした"));
      };
      if (toStage) {
        // 前から git にあるファイルは -u で入れる（.gitignore で外したフォルダの中にあると、ふつうの add は断る）
        await each(["add", "-u"], targets.filter((f) => !f.untracked));
        await each(["add"], targets.filter((f) => f.untracked));
      } else {
        // まだコミットが無いとき。-f は、入れたあとに直したファイルも外すため（--cached なので、作業中のファイルは消えない）
        await each(s.head ? ["reset", "-q", "HEAD"] : ["rm", "-q", "-f", "--cached"], targets);
      }
    });

  return {
    status,
    stage: (paths: string[] | null) => move(paths, true),
    unstage: (paths: string[] | null) => move(paths, false),

    /** 1 つのファイルの差分（staged: 前のコミットとステージ。そうでなければ、ステージと今のファイル） */
    async diff(path: string, staged: boolean): Promise<GitDiff> {
      const reason = await unusable();
      if (reason) throw new HttpError(400, reason);
      const f = (await parsed()).files.find((x) => x.path === path && x.staged === staged);
      if (!f) return { path, staged, gone: true, binary: false, hunks: [] };
      const head = { ...f, binary: false, hunks: [] };
      if (isSecretPath(path) || (f.oldPath && isSecretPath(f.oldPath))) return { ...head, secret: true };
      let r: ReturnType<typeof parsePatch>;
      let whole = false;
      if (f.untracked) {
        const t = files.read(path);
        if (!("text" in t)) return { ...head, binary: true };
        const lines = t.text.split("\n");
        if (lines.at(-1) === "") lines.pop();
        r = { binary: false, hunks: lines.length ? [{ oldStart: 0, newStart: 1, title: "", lines: lines.map((l) => `+${l}`) }] : [] };
      } else {
        const patch = async (context: number) =>
          parsePatch(await read(["-c", "diff.suppressBlankEmpty=false", "diff", ...(staged ? ["--cached"] : []), `-U${context}`, "-M", "--no-color", "--no-ext-diff", "--no-textconv", "--", ...(f.oldPath ? [f.oldPath] : []), path]));
        // ファイルの全部の行を出す。長すぎて途中で切れるなら、変わった所の前後だけにする
        r = await patch(MAX_DIFF_LINES);
        whole = r.hunks.length === 1 && r.hunks[0]!.lines.length <= MAX_DIFF_LINES;
        if (!whole && r.hunks.length) r = await patch(3);
      }
      let left = MAX_DIFF_LINES;
      const hunks = r.hunks.flatMap((h) => {
        if (left <= 0) return [];
        const lines = h.lines.slice(0, left);
        left -= lines.length;
        return [{ ...h, lines }];
      });
      return { ...head, ...r, hunks, ...(whole ? { whole } : {}), ...(r.hunks.reduce((a, h) => a + h.lines.length, 0) > MAX_DIFF_LINES ? { truncated: true } : {}) };
    },

    /** ステージの差分の文と、最近のコミットの題（Claude にメッセージの案を作らせるため）。秘匿ファイルは入れない */
    async forMessage(): Promise<{ patch: string; recent: string[] }> {
      const s = await parsed();
      const paths = s.files.filter((f) => f.staged && !isSecretPath(f.path) && !(f.oldPath && isSecretPath(f.oldPath))).flatMap((f) => (f.oldPath ? [f.oldPath, f.path] : [f.path]));
      if (!paths.length) throw new HttpError(400, "ステージに入っているファイルがありません");
      const few = paths.slice(0, CHUNK);
      const [stat, patch, log] = await Promise.all([
        read(["diff", "--cached", "--stat", "-M", "--", ...few]),
        read(["diff", "--cached", "-U2", "-M", "--no-color", "--no-ext-diff", "--no-textconv", "--", ...few]),
        s.head ? read(["log", "--format=%s", "-n", "10"]) : "",
      ]);
      return { patch: `${stat}\n${patch}`, recent: log.split("\n").filter(Boolean) };
    },

    commit: (message: string) =>
      exclusive(async () => {
        if (!message.trim()) throw new HttpError(400, "メッセージを書いてください");
        const s = await ready();
        if (!s.branch) throw new HttpError(409, "ブランチに居ません（detached HEAD）。ターミナルでブランチを作ってください");
        if (!s.files.some((f) => f.staged)) throw new HttpError(409, "ステージに入っているファイルがありません");
        await g(["commit", "-q", "-m", message.trim()], { timeoutMs: HOOK_MS, errorLines: 40, env: { GIT_EDITOR: "true" } }).catch(fail("コミットできませんでした"));
        return { sha: (await read(["rev-parse", "--short", "HEAD"])).trim() };
      }),

    /** push の前に確かめるもの: どこへ・何を送るか */
    async pushPlan(): Promise<PushPlan> {
      const reason = await unusable();
      if (reason) throw new HttpError(400, reason);
      const t = await pushTarget();
      if (!t) throw new HttpError(409, "送り先（リモート）が無いか、ブランチに居ません");
      const [head, count, log] = await Promise.all([read(["rev-parse", "HEAD"]), countUnpushed(t), read(["log", "--format=%H%x1f%an%x1f%aI%x1f%s", "-n", "50", ...range(t), "--"])]);
      return { remote: t.remote, branch: t.branch, fresh: t.fresh, shared: SHARED.has(t.branch), head: head.trim(), count, commits: parseLog(log) };
    },
    push: (plan: { remote: string; branch: string; head: string }) =>
      exclusive(async () => {
        const t = await pushTarget();
        const head = (await read(["rev-parse", "HEAD"])).trim();
        if (!t || t.remote !== plan.remote || t.branch !== plan.branch || head !== plan.head) throw new HttpError(409, "確かめたときから、ブランチかコミットが変わっています。もう一度確かめてください");
        // 確かめたコミットを、そのブランチへ（+ を付けないので、強制にはならない）
        await g(["push", "--no-force", "--no-follow-tags", t.remote, `${head}:refs/heads/${t.branch}`], { timeoutMs: NET_MS, errorLines: 20 }).catch(
          fail("push できませんでした。ほかの人の新しいコミットがあるなら、先に pull してください"),
        );
        if (t.setUpstream) await g(["branch", "-q", `--set-upstream-to=${t.remote}/${t.branch}`]).catch(() => {});
      }),

    /** 送り先の新しいコミットを調べる（作業中のファイルには触らない） */
    fetch: () => exclusive(async () => void (await g(["fetch", "-q"], { timeoutMs: NET_MS, errorLines: 10 }).catch(fail("最新を調べられませんでした")))),
    pull: () =>
      exclusive(async () => {
        const s = await ready();
        if (!s.upstream) throw new HttpError(409, "このブランチには、取ってくる元（上流のブランチ）がありません");
        await g(["fetch", "-q"], { timeoutMs: NET_MS, errorLines: 10 }).catch(fail("最新を取ってこられませんでした"));
        const now = await parsed();
        if (!now.behind) return { count: 0 };
        if (now.ahead) throw new HttpError(409, `手元に ${now.ahead} 個、${s.upstream} に ${now.behind} 個のコミットがあり、履歴が分かれています。ターミナルで merge か rebase をしてください`);
        await g(["-c", "merge.autoStash=false", "merge", "-q", "--ff-only", "@{upstream}"], { errorLines: 20 }).catch(fail("取り込めませんでした。まだコミットしていない変更とぶつかっているなら、先にコミットしてください"));
        return { count: now.behind };
      }),
  };
}

export type GitService = ReturnType<typeof createGitService>;
