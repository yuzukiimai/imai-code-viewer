// import の書き方（"../x.js"・"@/x"・"@my/pkg/x"）を、見ているフォルダの中のファイルの場所に直す。
// 設定なしで分かるものを使う:
// - 相対パス（./・../）
// - tsconfig*.json の compilerOptions.paths（と baseUrl）。その tsconfig のあるフォルダの中のファイルにだけ効かせる
// - 同じリポジトリの中のパッケージ（package.json の name。モノレポの @my/common など）
// - profile.json の importAliases（{ "@/": "app/web/src/" }）。上で分からないときのために書ける
// どれにも当たらなければ、ライブラリ（node_modules など）とみなして null を返す。
import { posix } from "node:path";

export type Resolver = {
  /** from のファイルの spec を、ファイルの場所にする。ライブラリなら null */
  resolve(from: string, spec: string): string | null;
};

type PathsRule = { dir: string; pattern: string; targets: string[] };
type Pkg = { name: string; dir: string; entry: string[] };

const CODE_EXT = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];

/** コメントと最後のカンマを許す JSON（tsconfig の書き方）を読む */
export function parseJsonc(text: string): unknown {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
    } else if (c === "/" && text[i + 1] === "*") {
      const e = text.indexOf("*/", i + 2);
      i = e < 0 ? text.length : e + 2;
    } else {
      out += c;
      i++;
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function createResolver(files: string[], read: (path: string) => string | null, aliases: Record<string, string> = {}): Resolver {
  const exists = new Set(files);
  const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

  // ---- tsconfig の paths ----
  const rules: PathsRule[] = [];
  const configs = files.filter((f) => /(^|\/)tsconfig[\w.-]*\.json$/.test(f) && !f.includes("node_modules/"));
  /** tsconfig を読み、extends をたどって compilerOptions を重ねる（リポジトリの中のものだけ） */
  const optionsOf = (path: string, depth = 0): { baseUrl?: string; paths?: Record<string, string[]>; pathsDir?: string } => {
    const text = read(path);
    if (!text || depth > 4) return {};
    let j: Record<string, unknown>;
    try {
      j = obj(parseJsonc(text));
    } catch {
      return {};
    }
    const dir = dirOf(path);
    let base: { baseUrl?: string; paths?: Record<string, string[]>; pathsDir?: string } = {};
    const ext = typeof j.extends === "string" ? j.extends : null;
    if (ext && ext.startsWith(".")) {
      let p = posix.normalize(posix.join(dir, ext));
      if (!p.endsWith(".json")) p += ".json";
      if (exists.has(p)) base = optionsOf(p, depth + 1);
    }
    const co = obj(j.compilerOptions);
    const out = { ...base };
    if (typeof co.baseUrl === "string") out.baseUrl = posix.normalize(posix.join(dir, co.baseUrl));
    if (co.paths && typeof co.paths === "object") {
      out.paths = Object.fromEntries(Object.entries(obj(co.paths)).map(([k, v]) => [k, Array.isArray(v) ? v.map(String) : []]));
      out.pathsDir = dir;
    }
    return out;
  };
  for (const c of configs) {
    const o = optionsOf(c);
    if (!o.paths) continue;
    const root = o.baseUrl ?? o.pathsDir ?? dirOf(c);
    for (const [pattern, targets] of Object.entries(o.paths)) {
      rules.push({ dir: dirOf(c), pattern, targets: targets.map((t) => posix.normalize(posix.join(root, t))) });
    }
  }
  // 深いフォルダの tsconfig を先に（近いものを使う）
  rules.sort((a, b) => b.dir.length - a.dir.length);

  // ---- 同じリポジトリの中のパッケージ ----
  const pkgs: Pkg[] = [];
  for (const f of files.filter((x) => /(^|\/)package\.json$/.test(x) && !x.includes("node_modules/"))) {
    try {
      const j = obj(JSON.parse(read(f) ?? "{}"));
      if (typeof j.name !== "string" || !j.name) continue;
      const dir = dirOf(f);
      const dot = obj(obj(j.exports)["."]);
      const entry = [j.types, j.typings, j.module, j.main, typeof j.exports === "string" ? j.exports : null, dot.types, dot.import, dot.default, dot.require]
        .filter((x): x is string => typeof x === "string")
        .map((x) => posix.normalize(posix.join(dir, x)));
      pkgs.push({ name: j.name, dir, entry });
    } catch {
      // 読めない package.json は使わない
    }
  }
  pkgs.sort((a, b) => b.name.length - a.name.length);

  /** 拡張子を足す・index を探す（.js と書いて .ts を読む書き方も） */
  const file = (base: string): string | null => {
    const b = posix.normalize(base).replace(/^\.\//, "");
    if (exists.has(b)) return b;
    const noExt = b.replace(/\.(js|jsx|mjs|cjs)$/, "");
    for (const e of CODE_EXT) if (exists.has(noExt + e)) return noExt + e;
    for (const e of CODE_EXT) if (exists.has(`${b}/index${e}`)) return `${b}/index${e}`;
    if (exists.has(`${noExt}.d.ts`)) return `${noExt}.d.ts`;
    return null;
  };

  return {
    resolve(from, spec) {
      if (spec.startsWith(".")) return file(posix.join(dirOf(from), spec));
      if (spec.startsWith("/")) return null;
      // tsconfig の paths（from を含むフォルダの tsconfig のもの）
      for (const r of rules) {
        if (r.dir && !from.startsWith(`${r.dir}/`)) continue;
        const star = r.pattern.indexOf("*");
        const hit = star < 0 ? spec === r.pattern : spec.startsWith(r.pattern.slice(0, star)) && spec.endsWith(r.pattern.slice(star + 1)) && spec.length >= r.pattern.length - 1;
        if (!hit) continue;
        const mid = star < 0 ? "" : spec.slice(star, spec.length - (r.pattern.length - star - 1));
        for (const t of r.targets) {
          const p = file(t.replace("*", mid));
          if (p) return p;
        }
      }
      // profile.json の importAliases
      for (const [prefix, to] of Object.entries(aliases)) {
        if (spec.startsWith(prefix)) {
          const p = file(posix.join(to, spec.slice(prefix.length)));
          if (p) return p;
        }
      }
      // 同じリポジトリの中のパッケージ
      for (const p of pkgs) {
        if (spec !== p.name && !spec.startsWith(`${p.name}/`)) continue;
        const sub = spec.slice(p.name.length + 1);
        if (!sub) {
          for (const e of [...p.entry, `${p.dir}/src/index`, `${p.dir}/index`]) {
            const f = file(e.replace(/\.d\.ts$/, ""));
            if (f) return f;
          }
          return null;
        }
        return file(posix.join(p.dir, sub)) ?? file(posix.join(p.dir, "src", sub));
      }
      return null;
    },
  };
}

/** ライブラリの名前（"@tanstack/react-router/x" → "@tanstack/react-router"） */
export function libName(spec: string): string {
  if (spec.startsWith("node:")) return spec;
  const parts = spec.split("/");
  return spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!;
}
