// フォルダの中のファイルを一覧にし、読む。
// - git のフォルダ: git が管理しているファイルと、まだ管理していないが .gitignore で外していないファイル
// - 普通のフォルダ: フォルダをたどる。node_modules などの大きなフォルダは見ない
// どちらでも、秘匿情報らしいファイル（secrets.ts）は出さない。
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { isSecretPath } from "./secrets.ts";

export type ReadError = { error: string; status: number };
export type ReadResult = { text: string } | ReadError;
export type BytesResult = { bytes: Buffer } | ReadError;
/** 読んでよいファイルの、本当の場所と大きさ（大きいファイルを少しずつ送るため） */
export type LocateResult = { abs: string; size: number } | ReadError;

export type FileSource = {
  list(): string[];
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

export function createFileSource(root: string, opts: { isGit: boolean; maxFileBytes: number }): FileSource {
  const R = realpathSync(resolve(root));
  let cache = { at: 0, list: [] as string[], set: new Set<string>() };

  const refresh = () => {
    if (Date.now() - cache.at < CACHE_MS) return;
    const list = (opts.isGit ? listGit(R) : listDir(R)).filter((p) => !isSecretPath(p));
    cache = { at: Date.now(), list, set: new Set(list) };
  };

  const has = (path: string) => {
    refresh();
    return cache.set.has(path);
  };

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
