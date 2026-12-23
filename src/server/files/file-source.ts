// フォルダの中のファイルを一覧にし、読む。
// - git のフォルダ: git が管理しているファイルと、まだ管理していないが .gitignore で外していないファイル
// - 普通のフォルダ: フォルダをたどる。node_modules などの大きなフォルダは見ない
// - .gitignore で外したファイルは、ふだんの一覧（list）には入れず、listIgnored で別に返す（ツリーの「外したファイルも」）。
//   開く・読むことはできるが、検索・機能の地図などの、コードを調べる処理には混ぜない
// どちらでも、秘匿情報らしいファイル（secrets.ts）は出さない。
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { isIgnoredSecretPath, isSecretPath } from "./secrets.ts";

export type ReadError = { error: string; status: number };
export type ReadResult = { text: string } | ReadError;
export type BytesResult = { bytes: Buffer } | ReadError;
/** 読んでよいファイルの、本当の場所と大きさ（大きいファイルを少しずつ送るため） */
export type LocateResult = { abs: string; size: number } | ReadError;

export type IgnoredFiles = {
  files: string[];
  /** 多すぎて、途中でやめた */
  capped: boolean;
};

export type FileSource = {
  list(): string[];
  /** .gitignore で外したファイル（いつも調べ直す）。git のフォルダでなければ空 */
  listIgnored(): IgnoredFiles;
  /** ふだんの一覧（list）にあるか。外したファイルは入らない */
  listed(path: string): boolean;
  /** 開いてよいファイルか（外したファイルも入る） */
  has(path: string): boolean;
  read(path: string): ReadResult;
  /** maxBytes: 大きさの上限（無ければ、ふだんの上限） */
  readBytes(path: string, maxBytes?: number): BytesResult;
  /** 読んでよいファイルなら、場所と大きさを返す（中身は読まない。大きさの上限も見ない） */
  locate(path: string): LocateResult;
};

/** 普通のフォルダをたどるときに、入らないフォルダ */
const SKIP_DIRS = new Set([
  ".git", "node_modules", ".venv", "venv", "__pycache__", ".mypy_cache", ".pytest_cache",
  "dist", "build", "out", "target", ".next", ".nuxt", ".turbo", ".cache", "coverage", ".idea", ".DS_Store",
]);
/** 外したファイルを集めるときに、入らないフォルダ（ライブラリと、道具が作る一時的なもの） */
const SKIP_IGNORED = /(^|\/)(\.git|node_modules|\.venv|venv|__pycache__|\.mypy_cache|\.pytest_cache|\.ruff_cache|\.turbo|\.cache|\.pnpm-store|\.DS_Store)(\/|$)/;
const MAX_IGNORED = 20_000;
const IGNORED_CACHE_MS = 5000;
const MAX_FILES = 50_000;
const NODE_MODULES = /(^|\/)node_modules(\/|$)/;
const CACHE_MS = 2000;

export function isGitRepo(root: string): boolean {
  try {
    const top = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: root, stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
    return realpathSync(top) === realpathSync(root);
  } catch {
    return false;
  }
}

function listGit(root: string): string[] {
  const out = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    maxBuffer: 128 * 1024 * 1024,
  });
  // node_modules は除く。取り出した PR/MR・ブランチのフォルダには、元のフォルダの node_modules を指すリンクを置くが、
  // .gitignore の「node_modules/」はリンク（フォルダではない）に当たらず、管理外のファイルとして出てくるため
  return [...new Set(out.toString("utf8").split("\0"))].filter((p) => p && !NODE_MODULES.test(p));
}

/**
 * .gitignore で外したファイル。git には外したフォルダの名前だけを聞き（--directory。node_modules の中まで数えさせない）、中は自分でたどる。
 * 浅いフォルダから順に見るので、多すぎて途中でやめても、大きな 1 つのフォルダだけで埋まりにくい。シンボリックリンクは出さない
 */
function listIgnoredGit(root: string, hideDir: string | null): IgnoredFiles {
  const out = execFileSync("git", ["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"], {
    cwd: root,
    maxBuffer: 128 * 1024 * 1024,
  });
  const files = new Set<string>();
  const dirs: string[] = [];
  const hidden = (p: string) => SKIP_IGNORED.test(p) || (hideDir !== null && (p === hideDir || p.startsWith(`${hideDir}/`)));
  const add = (p: string) => {
    if (!hidden(p) && !isIgnoredSecretPath(p)) files.add(p);
  };
  for (const p of out.toString("utf8").split("\0").filter(Boolean)) {
    if (p.endsWith("/")) dirs.push(p.slice(0, -1));
    else if (lstatSync(join(root, p), { throwIfNoEntry: false })?.isFile()) add(p);
  }
  // 見ている間に dirs の後ろへ足していく（浅い順になる）
  for (let i = 0; i < dirs.length && files.size < MAX_IGNORED; i++) {
    const d = dirs[i]!;
    if (hidden(d)) continue;
    let entries;
    try {
      entries = readdirSync(join(root, d), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e.isDirectory()) dirs.push(`${d}/${e.name}`);
      else if (e.isFile()) add(`${d}/${e.name}`);
    }
  }
  return { files: [...files].slice(0, MAX_IGNORED).sort(), capped: files.size >= MAX_IGNORED };
}

function listDir(root: string): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    if (out.length >= MAX_FILES) return;
    let entries;
    try {
      entries = readdirSync(join(root, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (out.length >= MAX_FILES) return;
      const p = rel ? `${rel}/${e.name}` : e.name;
      // シンボリックリンクはたどらない（フォルダの外を指していることがあるため）
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(p);
      } else if (e.isFile()) out.push(p);
    }
  };
  walk("");
  return out.sort();
}

export function createFileSource(root: string, opts: { isGit: boolean; maxFileBytes: number; dataHome?: string }): FileSource {
  const R = realpathSync(resolve(root));
  let cache = { at: 0, list: [] as string[], set: new Set<string>() };
  let ignored = { at: 0, set: new Set<string>() };
  // 保存データの場所がこのフォルダの中にあれば、外したファイルとしても出さない（質問の記録などで、読むものではないため）
  let hideDir: string | null = null;
  try {
    const rel = opts.dataHome ? relative(R, realpathSync(resolve(opts.dataHome))).split(sep).join("/") : "";
    if (rel && !rel.startsWith("..") && !isAbsolute(rel)) hideDir = rel;
  } catch {
    // 保存データの場所がまだ無い
  }

  const listIgnored = (): IgnoredFiles => {
    if (!opts.isGit) return { files: [], capped: false };
    const r = listIgnoredGit(R, hideDir);
    ignored = { at: Date.now(), set: new Set(r.files) };
    return r;
  };
  /** 外したファイルか。集めるのは重いことがあるので、本当にあるファイルのときだけ調べる */
  const isIgnored = (path: string) => {
    if (!opts.isGit || !path || SKIP_IGNORED.test(path) || path.split("/").includes("..")) return false;
    try {
      if (!lstatSync(join(R, path)).isFile()) return false;
      if (Date.now() - ignored.at > IGNORED_CACHE_MS) listIgnored();
    } catch {
      return false;
    }
    return ignored.set.has(path);
  };

  const refresh = () => {
    if (Date.now() - cache.at < CACHE_MS) return;
    const list = (opts.isGit ? listGit(R) : listDir(R)).filter((p) => !isSecretPath(p));
    cache = { at: Date.now(), list, set: new Set(list) };
  };

  const listed = (path: string) => {
    refresh();
    return cache.set.has(path);
  };
  const has = (path: string) => listed(path) || isIgnored(path);

  /** 一覧にあるファイルの場所と大きさ。シンボリックリンクは開かない */
  const locate = (path: string): LocateResult => {
    if (!has(path)) return { error: "このフォルダのファイルではありません", status: 404 };
    const abs = join(R, path);
    try {
      // シンボリックリンクは開かない（git には登録できるので、リポジトリの外を指されることがある）
      if (realpathSync(abs) !== abs || !abs.startsWith(R + sep)) {
        return { error: "シンボリックリンクのファイルは開きません", status: 404 };
      }
      return { abs, size: statSync(abs).size };
    } catch {
      return { error: "ファイルが見つかりません（消えたのかもしれません）", status: 404 };
    }
  };
  /** 一覧にあるファイルを、そのままのバイト列で読む。シンボリックリンクと大きすぎるファイルは読まない */
  const readBytes = (path: string, maxBytes = opts.maxFileBytes): BytesResult => {
    const at = locate(path);
    if ("error" in at) return at;
    if (at.size > maxBytes) return { error: "ファイルが大きすぎます", status: 413 };
    try {
      return { bytes: readFileSync(at.abs) };
    } catch {
      return { error: "ファイルが見つかりません（消えたのかもしれません）", status: 404 };
    }
  };

  return {
    list() {
      refresh();
      return cache.list;
    },
    listIgnored,
    listed,
    has,
    read(path) {
      const r = readBytes(path);
      if ("error" in r) return r;
      if (r.bytes.includes(0)) return { error: "テキストではないファイルです", status: 415 };
      return { text: r.bytes.toString("utf8") };
    },
    readBytes,
    locate,
  };
}
