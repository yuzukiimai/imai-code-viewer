// ブランチ・PR/MR を取り出して見る。
// 選んだものを <dataHome>/worktrees/<元の id>/<key>/ に git worktree で取り出し、「子のプロジェクト」として登録する。
// 今の作業フォルダのブランチは切り替えないので、手元の作業やコミットしていない変更には触らない。
// 取ってきたコミットの目印は refs/icv/pr-12・refs/icv/mr-62 に置く（ブランチを増やさない）。
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import type { BranchRef, CheckoutInfo, OpenCheckoutBody, ProjectDataSummary, ProjectInfo, FetchResult, RefsResult, ReviewRequest } from "../../shared/types.ts";
import type { Config } from "../config.ts";
import { baseRefOf, commitExists, currentBranch, isSafeRefName, mergeBase, revParse } from "../git/refs.ts";
import { git } from "../git/run.ts";
import { HttpError } from "../http/respond.ts";
import { detectHost } from "../hosts/detect.ts";
import type { Host } from "../hosts/host.ts";
import { loadProfile } from "../projects/profile.ts";
import { readJsonFile } from "../store/json-file.ts";
import type { Registry } from "../projects/registry.ts";
import type { Workspace } from "../projects/workspace.ts";

const LIST_CACHE_MS = 60_000;
const FETCH_TIMEOUT = 120_000;

type HostLists = { host: Host | null; error?: string; open: ReviewRequest[]; merged: ReviewRequest[] };

export type CheckoutServiceDeps = { config: Config; registry: Registry; workspace: Workspace };

/** ブランチ名から、フォルダとデータの名前を作る。文字を置き換えたときは、ぶつからないようにハッシュを足す */
export function branchKey(name: string): string {
  const safe = name.replace(/[^\w.-]+/g, "-").replace(/^[-.]+/, "").slice(0, 60);
  return safe === name ? `branch-${safe}` : `branch-${safe}-${createHash("sha256").update(name).digest("hex").slice(0, 6)}`;
}

/**
 * 取り出したフォルダから、元のフォルダの node_modules を指す（言語サーバーがライブラリの型を読むため。入れ直さない）。
 * package.json のあるフォルダごとに、元のフォルダに node_modules があれば置く
 */
async function linkNodeModules(mainRoot: string, dir: string) {
  const out = await git(dir, ["ls-files", "-z", "--", "package.json", "*/package.json"]).catch(() => "");
  const dirs = new Set(["."]);
  for (const p of out.split("\0").filter(Boolean)) if (!p.split("/").includes("node_modules")) dirs.add(dirname(p));
  for (const d of [...dirs].slice(0, 50)) {
    const src = join(mainRoot, d, "node_modules");
    const dst = join(dir, d, "node_modules");
    if (!existsSync(src) || !existsSync(join(dir, d))) continue;
    try {
      lstatSync(dst);
      continue; // もうある
    } catch {
      symlinkSync(src, dst);
    }
  }
}

export function createCheckoutService({ config, registry, workspace }: CheckoutServiceDeps) {
  const listCache = new Map<string, { at: number; value: Promise<HostLists> }>();
  /** 比べる元のブランチ（profile.json の map.baseRef） */
  const mainBase = (parent: ProjectInfo) => loadProfile(registry.dataDirOf(parent.id)).map?.baseRef;
  /** 同じものを同時に取り出さないよう、元のプロジェクトごとに順番に行う */
  const queues = new Map<string, Promise<unknown>>();
  const serial = <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    const prev = queues.get(key) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    queues.set(key, next.catch(() => {}));
    return next;
  };

  /** 元のプロジェクト。子から呼ばれたら、その元 */
  function rootOf(id: string): ProjectInfo {
    const p = registry.get(id);
    if (!p) throw new HttpError(404, "プロジェクトが見つかりません");
    const parent = p.parentId ? registry.get(p.parentId) : p;
    if (!parent) throw new HttpError(404, "元のプロジェクトが見つかりません。もう一度フォルダを選んでください");
    if (!parent.isGit) throw new HttpError(400, "git のフォルダではないので、ブランチ・PR/MR は見られません");
    return parent;
  }

  const worktreesDir = (parentId: string) => join(config.dataHome, "worktrees", parentId);

  /** 一覧に出しているフォルダ（子ではないもの） */
  function topOf(id: string): ProjectInfo {
    const p = registry.get(id);
    if (!p) throw new HttpError(404, "プロジェクトが見つかりません");
    if (p.parentId) throw new HttpError(400, "取り出した PR/MR・ブランチは、「変更」の一覧から片付けてください");
    return p;
  }

  async function host(parent: ProjectInfo): Promise<Host | { error: string }> {
    return detectHost(parent.root, config, loadProfile(registry.dataDirOf(parent.id)).host);
  }

  function lists(parent: ProjectInfo): Promise<HostLists> {
    const hit = listCache.get(parent.id);
    if (hit && Date.now() - hit.at < LIST_CACHE_MS) return hit.value;
    const value = (async (): Promise<HostLists> => {
      const h = await host(parent);
      if ("error" in h) return { host: null, error: h.error, open: [], merged: [] };
      const [open, merged] = await Promise.allSettled([h.list("open"), h.list("merged")]);
      const err = [open, merged].find((r) => r.status === "rejected");
      return {
        host: h,
        ...(err ? { error: `${h.kind === "github" ? "gh" : "glab"} で一覧を読めませんでした: ${(err.reason as Error).message}` } : {}),
        open: open.status === "fulfilled" ? open.value : [],
        merged: merged.status === "fulfilled" ? merged.value : [],
      };
    })();
    listCache.set(parent.id, { at: Date.now(), value });
    // 読めなかったときは覚えない（すぐ読み直せるように）
    value.then((v) => v.error && listCache.delete(parent.id));
    return value;
  }

  async function branches(root: string): Promise<BranchRef[]> {
    const out = await git(root, [
      "for-each-ref",
      "--sort=-committerdate",
      "--count=200",
      "--format=%(refname)%1f%(committerdate:iso-strict)%1f%(authorname)%1f%(subject)",
      "refs/heads",
      "refs/remotes/origin",
    ]);
    return out
      .split("\n")
      .filter(Boolean)
      .map((l) => {
        const [ref = "", date = "", author = "", subject = ""] = l.split("\x1f");
        return { name: ref.replace(/^refs\/(heads|remotes)\//, ""), remote: ref.startsWith("refs/remotes/"), date, author, subject };
      })
      .filter((b) => !b.name.endsWith("/HEAD"));
  }

  /** 取り出す（前に取り出したものがあれば、そのコミットに合わせる。中身は読むだけなので、手で変えた所は捨てる） */
  async function ensureWorktree(parent: ProjectInfo, key: string, commit: string): Promise<string> {
    const base = worktreesDir(parent.id);
    const dir = join(base, key);
    let reuse = false;
    if (existsSync(join(dir, ".git"))) {
      const top = await git(dir, ["rev-parse", "--show-toplevel"]).catch(() => "");
      reuse = !!top && realpathSync(top.trim()) === realpathSync(dir);
    }
    if (reuse) {
      await git(dir, ["checkout", "-q", "--detach", "-f", commit]);
    } else {
      // 壊れた残りがあれば消す（このアプリが作る場所の中だけ）
      if (existsSync(dir) && dir.startsWith(base + sep)) rmSync(dir, { recursive: true, force: true });
      await git(parent.root, ["worktree", "prune"]);
      await git(parent.root, ["worktree", "add", "-q", "--detach", dir, commit], { timeoutMs: FETCH_TIMEOUT });
    }
    await linkNodeModules(parent.root, dir);
    return dir;
  }

  async function fetchRef(root: string, src: string, dst: string) {
    await git(root, ["fetch", "-q", "origin", `+${src}:${dst}`], { timeoutMs: FETCH_TIMEOUT });
  }

  async function openRequest(parent: ProjectInfo, n: number): Promise<ProjectInfo> {
    if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, "PR・MR の番号が正しくありません");
    const h = await host(parent);
    if ("error" in h) throw new HttpError(400, h.error);
    const label = `${h.mark}${n}`;
    const d = await h.view(n).catch((e: Error) => {
      throw new HttpError(502, `${label} を読めませんでした: ${e.message}`);
    });
    try {
      await fetchRef(parent.root, h.headRef(n), h.localRef(n));
      if (d.target && isSafeRefName(d.target)) await fetchRef(parent.root, `refs/heads/${d.target}`, `refs/remotes/origin/${d.target}`).catch(() => {});
    } catch (e) {
      throw new HttpError(502, `${label} のコードを取ってこられませんでした: ${(e as Error).message}`);
    }
    const head = await revParse(parent.root, h.localRef(n));
    // 比べる元: GitLab は MR が持っている base_sha（「変更」タブと同じ）。
    // GitHub は baseRefOid（比べる先のブランチの先頭）と head の merge-base。無ければ比べる先のブランチと分かれた所
    let baseSha: string | null = null;
    let baseLabel = "";
    if (h.kind === "gitlab" && d.baseSha && (await commitExists(parent.root, d.baseSha))) {
      baseSha = d.baseSha;
      baseLabel = `${label} の比べる元（${d.target}）`;
    } else {
      const targetRef = d.target && isSafeRefName(d.target) && (await commitExists(parent.root, `origin/${d.target}`)) ? `origin/${d.target}` : null;
      const ref = d.baseSha && (await commitExists(parent.root, d.baseSha)) ? d.baseSha : (targetRef ?? (await baseRefOf(parent.root, mainBase(parent))));
      if (ref) baseSha = await mergeBase(parent.root, ref, head);
      baseLabel = `${d.target || ref} と分かれた所`;
    }
    if (!baseSha) throw new HttpError(500, `${label} の比べる元が見つかりません`);
    const key = h.keyOf(n);
    const checkout: CheckoutInfo = {
      kind: "request",
      key,
      label,
      host: h.kind,
      number: n,
      title: d.title,
      author: d.author,
      description: d.description,
      url: d.url,
      state: d.state,
      ...(d.mergedAt ? { mergedAt: d.mergedAt } : {}),
      source: d.source,
      target: d.target,
      baseSha,
      baseLabel,
      headSha: head,
      fetchedAt: new Date().toISOString(),
    };
    const dir = await ensureWorktree(parent, key, head);
    return workspace.openChild(dir, parent, checkout);
  }

  async function openBranch(parent: ProjectInfo, name: string): Promise<ProjectInfo> {
    if (!isSafeRefName(name)) throw new HttpError(400, "ブランチ名が正しくありません");
    const remote = name.startsWith("origin/");
    const branch = remote ? name.slice("origin/".length) : name;
    // 元のフォルダが今そのブランチに居るなら、元のフォルダをそのまま見る（コミットしていない変更も見える）
    if (!remote && (await currentBranch(parent.root)) === branch) return parent;
    const ref = remote ? `refs/remotes/origin/${branch}` : `refs/heads/${branch}`;
    if (remote) await fetchRef(parent.root, `refs/heads/${branch}`, ref).catch(() => {}); // つながらなくても、手元にあるものを使う
    if (!(await commitExists(parent.root, ref))) throw new HttpError(404, `${name} というブランチがありません`);
    // そのブランチの PR/MR が開いていれば、それを開く（比べる元と題・説明・コメントを使う）
    const l = await lists(parent).catch(() => null);
    const req = l?.open.find((r) => r.source === branch);
    if (req) return openRequest(parent, req.number);
    const head = await revParse(parent.root, ref);
    const baseRef = await baseRefOf(parent.root, mainBase(parent));
    const baseSha = (baseRef && (await mergeBase(parent.root, baseRef, head))) || head;
    const key = branchKey(name);
    const checkout: CheckoutInfo = {
      kind: "branch",
      key,
      label: name,
      source: branch,
      ...(baseRef ? { target: baseRef.replace(/^origin\//, "") } : {}),
      baseSha,
      baseLabel: baseRef ? `${baseRef} と分かれた所` : "（比べる元なし）",
      headSha: head,
      fetchedAt: new Date().toISOString(),
    };
    const dir = await ensureWorktree(parent, key, head);
    return workspace.openChild(dir, parent, checkout);
  }

  /** 手元の既定のブランチが、origin のものより何コミット古い（新しい）か。手元に無ければ null */
  async function defaultDrift(parent: ProjectInfo): Promise<{ name: string; behind: number; ahead: number } | null> {
    const root = parent.root;
    const ref = await baseRefOf(root, mainBase(parent));
    if (!ref?.startsWith("origin/")) return null;
    const name = ref.slice("origin/".length);
    if (!(await commitExists(root, `refs/heads/${name}`))) return null;
    const out = await git(root, ["rev-list", "--left-right", "--count", `refs/heads/${name}...${ref}`]).catch(() => "");
    const [ahead = 0, behind = 0] = out.trim().split(/\s+/).map(Number);
    return { name, behind, ahead };
  }

  function childOf(id: string): ProjectInfo & { parentId: string; checkout: CheckoutInfo } {
    const c = registry.get(id);
    if (!c?.parentId || !c.checkout) throw new HttpError(400, "取り出した PR/MR・ブランチではありません");
    return c as ProjectInfo & { parentId: string; checkout: CheckoutInfo };
  }

  /** 消えるものを数える。子（取り出した PR/MR・ブランチ）のデータと、取り出したフォルダも含める */
  function summarize(id: string, name: string, root: string): ProjectDataSummary {
    const kids = registry.all().filter((p) => p.parentId === id);
    const dirs = [id, ...kids.map((c) => c.id)].map(registry.dataDirOf);
    const count = (f: string) => dirs.reduce((n, d) => n + readJsonFile<unknown[]>(join(d, f), []).length, 0);
    const ja = readJsonFile<Record<string, unknown>>(join(registry.dataDirOf(id), "ja-index.json"), {});
    return {
      id,
      name,
      root,
      threads: count("threads.json"),
      notes: count("notes.json"),
      jaFiles: Object.keys(ja).length,
      tours: count("tours.json"),
      glossary: count("glossary.json"),
      checkouts: kids.length,
      bytes: [...dirs, worktreesDir(id)].reduce((n, d) => n + sizeOf(d), 0),
    };
  }

  /** 元のフォルダが一覧に無い子の、取り出したフォルダを片付ける。元の git の場所は、取り出したフォルダから調べる */
  async function removeWorktree(c: ProjectInfo): Promise<void> {
    const base = worktreesDir(c.parentId ?? "");
    if (!existsSync(c.root) || !existsSync(base) || !realpathSync(c.root).startsWith(realpathSync(base) + sep)) return;
    const common = (await git(c.root, ["rev-parse", "--path-format=absolute", "--git-common-dir"])).trim();
    const main = dirname(common);
    await git(main, ["worktree", "remove", "--force", c.root]);
    await git(main, ["worktree", "prune"]).catch(() => {});
    if (c.checkout?.kind === "request") await git(main, ["update-ref", "-d", `refs/icv/${c.checkout.key}`]).catch(() => {});
  }

  const service = {
    async refs(id: string): Promise<RefsResult> {
      const parent = rootOf(id);
      const [l, b, current, defaultBranch] = await Promise.all([lists(parent), branches(parent.root), currentBranch(parent.root), defaultDrift(parent)]);
      const baseRef = await baseRefOf(parent.root, mainBase(parent));
      return {
        host: l.host?.kind ?? null,
        mark: l.host?.mark ?? "#",
        ...(l.error ? { hostError: l.error } : {}),
        open: l.open,
        merged: l.merged,
        branches: b,
        current,
        ...(baseRef ? { base: baseRef.replace(/^origin\//, "") } : {}),
        ...(defaultBranch ? { defaultBranch } : {}),
        children: registry.children(parent.id),
      };
    },
    /** origin から最新のブランチを取ってくる。PR・MR の一覧も読み直す */
    /** git fetch。origin のブランチの前と後を比べて、何が新しくなったかを返す（新しいものが無ければ upToDate） */
    async fetchAll(id: string): Promise<FetchResult> {
      const parent = rootOf(id);
      listCache.delete(parent.id);
      const before = await remoteHeads(parent.root);
      await git(parent.root, ["fetch", "-q", "origin", "--prune"], { timeoutMs: FETCH_TIMEOUT }).catch((e: Error) => {
        throw new HttpError(502, `git fetch に失敗しました: ${e.message}`);
      });
      const after = await remoteHeads(parent.root);
      const updated = [...after].filter(([n, sha]) => before.has(n) && before.get(n) !== sha).map(([n]) => n);
      const added = [...after.keys()].filter((n) => !before.has(n));
      const removed = [...before.keys()].filter((n) => !after.has(n));
      return { upToDate: !updated.length && !added.length && !removed.length, updated, added, removed };
    },
    /** 取り出して、子のプロジェクトを返す（元のフォルダがそのブランチに居れば、元のプロジェクト） */
    open(id: string, body: Partial<OpenCheckoutBody>): Promise<ProjectInfo> {
      const parent = rootOf(id);
      return serial(parent.id, () => {
        if (body.kind === "request") return openRequest(parent, Number(body.number));
        if (body.kind === "branch") return openBranch(parent, String(body.name ?? ""));
        throw new HttpError(400, "kind は request か branch にしてください");
      });
    },
    /** 取り出したものを、最新に取り直す。新しいコミットが無ければ upToDate */
    async refresh(childId: string): Promise<{ project: ProjectInfo; upToDate: boolean }> {
      const c = childOf(childId);
      const parent = rootOf(c.parentId);
      const before = c.checkout.headSha;
      const project = await serial(parent.id, () =>
        c.checkout.kind === "request" ? openRequest(parent, c.checkout.number ?? 0) : openBranch(parent, c.checkout.label),
      );
      return { project, upToDate: project.id === childId && project.checkout?.headSha === before };
    },
    /** フォルダのデータを消す前に、消えるものを数える */
    dataSummary(id: string): ProjectDataSummary {
      const p = topOf(id);
      return summarize(id, p.name, p.root);
    },
    /**
     * 一覧に無いフォルダのデータ（「外す」で外したもの）。保存データの場所の projects/・worktrees/ にあって、一覧に無いもの。
     * 元のフォルダを外した、取り出した PR/MR・ブランチ（子）は、元のフォルダの id にまとめる
     */
    orphans(): ProjectDataSummary[] {
      const shown = new Set(registry.list().map((p) => p.id));
      const groups = new Set<string>();
      for (const base of ["projects", "worktrees"]) {
        for (const name of listDirs(join(config.dataHome, base))) {
          const p = registry.get(name);
          const group = p?.parentId ?? name;
          if (!shown.has(group)) groups.add(group);
        }
      }
      for (const p of registry.all()) if (p.parentId && !shown.has(p.parentId)) groups.add(p.parentId);
      return [...groups].sort().map((id) => summarize(id, id.replace(/-[0-9a-f]{8}$/, ""), ""));
    },
    /** 一覧に無いフォルダのデータを消す。取り出した PR/MR・ブランチは、元の git に頼んで片付ける（できなければフォルダを消すだけ） */
    async purgeOrphan(id: string): Promise<{ ok: true; warnings: string[] }> {
      if (!service.orphans().some((o) => o.id === id)) throw new HttpError(404, "一覧に無いフォルダのデータが見つかりません");
      const warnings: string[] = [];
      for (const c of registry.all().filter((p) => p.parentId === id)) {
        workspace.close(c.id);
        await removeWorktree(c).catch((e: Error) => warnings.push(`${c.name}: ${e.message}`));
        rmSync(registry.dataDirOf(c.id), { recursive: true, force: true });
        registry.forget(c.id);
      }
      workspace.close(id);
      rmSync(worktreesDir(id), { recursive: true, force: true });
      rmSync(registry.dataDirOf(id), { recursive: true, force: true });
      registry.forget(id);
      return { ok: true, warnings };
    },
    /**
     * フォルダのデータを全部消し、一覧から外す。取り出した PR/MR・ブランチは git worktree ごと片付ける。
     * 見ているフォルダ（コード）には触らない。消すのは保存データの場所の中だけ
     */
    async purgeProject(id: string): Promise<{ ok: true; warnings: string[] }> {
      topOf(id);
      const warnings: string[] = [];
      for (const c of registry.children(id)) {
        // 元のフォルダが無いなどで git で片付けられなくても、データは消す（取り出したフォルダは下でまとめて消す）
        await service.remove(c.id, true).catch((e: Error) => {
          warnings.push(`${c.name}: ${e.message}`);
          workspace.close(c.id);
          rmSync(registry.dataDirOf(c.id), { recursive: true, force: true });
          registry.forget(c.id);
        });
      }
      workspace.close(id);
      rmSync(worktreesDir(id), { recursive: true, force: true });
      rmSync(registry.dataDirOf(id), { recursive: true, force: true });
      registry.forget(id);
      return { ok: true, warnings };
    },
    /** 片付ける。purge なら、質問・メモなどのデータと、取ってきたコミットの目印も消し、一覧から外す */
    remove(childId: string, purge: boolean) {
      const c = childOf(childId);
      const parent = rootOf(c.parentId);
      return serial(parent.id, async () => {
        workspace.close(childId);
        const errors: string[] = [];
        const base = worktreesDir(parent.id);
        if (existsSync(c.root) && existsSync(base) && c.root.startsWith(realpathSync(base) + sep)) {
          await git(parent.root, ["worktree", "remove", "--force", c.root]).catch((e: Error) => {
            errors.push(`フォルダを消せませんでした: ${e.message}`);
          });
        }
        await git(parent.root, ["worktree", "prune"]).catch(() => {});
        if (purge) {
          rmSync(registry.dataDirOf(childId), { recursive: true, force: true });
          if (c.checkout.kind === "request") await git(parent.root, ["update-ref", "-d", `refs/icv/${c.checkout.key}`]).catch(() => {});
          registry.forget(childId);
        }
        if (errors.length) throw new HttpError(500, errors.join(" / "));
        return { ok: true };
      });
    },
  };
  return service;
}

export type CheckoutService = ReturnType<typeof createCheckoutService>;

/** フォルダの中のフォルダの名前（無ければ空） */
/** origin のブランチの名前（origin/ を除く）と、その先頭のコミット */
async function remoteHeads(root: string): Promise<Map<string, string>> {
  const out = await git(root, ["for-each-ref", "--format=%(refname:strip=3) %(objectname)", "refs/remotes/origin"]).catch(() => "");
  const m = new Map<string, string>();
  for (const line of out.split("\n")) {
    const [name, sha] = line.trim().split(" ");
    if (name && sha && name !== "HEAD") m.set(name, sha);
  }
  return m;
}

function listDirs(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return [];
  }
}

/** フォルダの中の大きさ（バイト）。リンクはたどらない */
function sizeOf(dir: string): number {
  let n = 0;
  const walk = (d: string) => {
    let ents;
    try {
      ents = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) n += lstatSync(p).size;
    }
  };
  walk(dir);
  return n;
}
