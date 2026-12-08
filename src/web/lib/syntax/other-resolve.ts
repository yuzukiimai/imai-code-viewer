// TS 以外のファイル（シェル・Python・Dockerfile・SQL・YAML・JSON・TOML・Markdown・HTML）の、マウスの下の書き方を見分ける。
// 構文解析はせず、行の文字列と字下げ（YAML）・カッコの入れ子（JSON）から見分ける。
// 辞書（dictionary-other.ts）と一緒に、TS 以外のファイルを開いたときに読み込む。
import { HTML_ALIAS, OTHER_GROUPS, type OtherEntry } from "./dictionary-other.ts";

/** 見分けた書き方。id は辞書の名前、start・end は行の中の文字の範囲 */
type Hit = { id: string; start: number; end: number; value?: string };
/** YAML・JSON・TOML のキーの場所（親のキーの並び）と、ファイルの中の説明（キーの上や後ろのコメント） */
export type KeyInfo = { key: string; path: string[]; comments: string[]; start: number; end: number; value?: boolean; keyLine?: number };

const ALL: Record<string, OtherEntry> = Object.assign({}, ...OTHER_GROUPS.map((g) => g.entries));
const canon = (id: string) => HTML_ALIAS[id] ?? id;
const has = (id: string) => !!ALL[canon(id)];

export function otherLangOf(path: string): string | null {
  const name = path.split("/").at(-1) ?? "";
  if (/^(docker-)?compose[\w.-]*\.ya?ml$/.test(name)) return "compose";
  if (name === ".gitlab-ci.yml" || /^\.gitlab\//.test(path) && /\.ya?ml$/.test(name)) return "gitlab";
  if (name === "pnpm-workspace.yaml") return "pnpmws";
  if (name === "package.json") return "pkg";
  if (/^tsconfig[\w.-]*\.json$/.test(name)) return "tsconfig";
  if (/^renovate\.json5?$/.test(name)) return "renovate";
  if (/^biome\.jsonc?$/.test(name)) return "biome";
  if (name === "devcontainer.json") return "devcontainer";
  if (name === "launch.json") return "launch";
  if (name === "cdk.json") return "cdk";
  if (name === "mise.toml" || name === ".mise.toml") return "mise";
  if (/\.jsonc?$/.test(name)) return "json";
  if (/\.toml$/.test(name)) return "toml";
  if (name === "Dockerfile" || /\.dockerfile$/i.test(name)) return "docker";
  if (/\.py$/.test(name)) return "py";
  if (/\.sql$/.test(name)) return "sql";
  if (/\.ya?ml$/.test(name)) return "yaml";
  if (/\.md$/.test(name)) return "md";
  if (/\.html?$/i.test(name)) return "html";
  if (/\.(sh|bash)$/.test(name) || /^\.githooks\//.test(path) || /^\.?bashrc$/.test(name)) return "sh";
  return null;
}

const wordAt = (text: string, off: number, re = /[A-Za-z_][\w-]*/g) => {
  for (const m of text.matchAll(re)) if (off >= m.index && off < m.index + m[0].length) return { w: m[0], s: m.index, e: m.index + m[0].length };
  return null;
};
// off にかかる正規表現の一致
const hitRe = (text: string, off: number, re: RegExp) => {
  for (const m of text.matchAll(re)) if (off >= m.index && off < m.index + m[0].length) return { s: m.index, e: m.index + m[0].length, m };
  return null;
};
// コメント（# から後ろ。引用符の中は除く）の始まり
const commentStart = (text: string) => {
  let q: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === q && text[i - 1] !== "\\") q = null; }
    else if (c === "\"" || c === "'") q = c;
    else if (c === "#" && (i === 0 || /\s/.test(text[i - 1] ?? ""))) return i;
  }
  return -1;
};
const R = (id: string, s: number, e: number): Hit => ({ id, start: s, end: e });

// ---- シェル（Dockerfile の RUN の中でも使う）----
function resolveSh(text: string, off: number, lineNo: number): Hit | null {
  if (lineNo === 1 && text.startsWith("#!")) return R("shShebang", 0, text.length);
  const cs = commentStart(text);
  if (cs >= 0 && off >= cs) return null;
  let h;
  if ((h = hitRe(text, off, /\$\{[A-Za-z_]\w*:?[-=?+][^}]*\}/g))) return R("shVarDefault", h.s, h.e);
  if ((h = hitRe(text, off, /\$[0-9@#?*$!]/g))) return R("shSpecial", h.s, h.e);
  if ((h = hitRe(text, off, /\$\{[^}]*\}|\$[A-Za-z_]\w*/g))) return R("shVar", h.s, h.e);
  if ((h = hitRe(text, off, /\$\(|`/g))) return R("shSubst", h.s, h.e);
  if ((h = hitRe(text, off, /<<-?\s*['"]?\w+['"]?/g))) return R("shHeredoc", h.s, h.e);
  if ((h = hitRe(text, off, /&&|\|\|/g))) return R("shAndOr", h.s, h.e);
  if ((h = hitRe(text, off, /\d?>&\d|&>|\d?>>?|</g))) return R("shRedirect", h.s, h.e);
  if ((h = hitRe(text, off, /\|/g))) return R("shPipe", h.s, h.e);
  if ((h = hitRe(text, off, /\[\[|\]\]|\[ | \]|(?<=\[ .*)-[a-z]{1,2}\b/g))) return R("shTest", h.s, h.e);
  if ((h = hitRe(text, off, /\\$/g))) return R("shCont", h.s, h.e);
  if ((h = hitRe(text, off, /["']/g))) return R("shQuote", h.s, h.e);
  const fn = text.match(/^\s*([\w-]+)\s*\(\)\s*\{/);
  if (fn && off < text.indexOf("(")) return R("shFunc", 0, text.indexOf("{") + 1);
  const w = wordAt(text, off);
  if (!w) return null;
  const MAP: Record<string, string | null> = { if: "shIf", then: "shIf", elif: "shIf", else: "shIf", fi: "shIf", for: "shFor", while: "shFor", until: "shFor", do: "shFor", done: "shFor", case: "shCase", esac: "shCase", export: "shExport", set: "shSet", local: "shLocal", source: "shSource", exit: "shExit", return: "shExit", echo: "shEcho", printf: "shEcho", test: "shTest", trap: "shTrap" };
  if (w.w === "in" && /\b(for|case)\b/.test(text)) return R(/\bcase\b/.test(text) ? "shCase" : "shFor", w.s, w.e);
  const hitId = MAP[w.w];
  if (hitId) return R(hitId, w.s, w.e);
  if (/^-[a-z]{1,2}$/.test(text.slice(w.s - 1, w.e)) && /\bset\b/.test(text)) return R("shSet", w.s - 1, w.e);
  return null;
}

// ---- Python ----
function resolvePy(text: string, off: number): Hit | null {
  const cs = commentStart(text);
  if (cs >= 0 && off >= cs) return null;
  let h;
  const t = text.trimStart();
  if (t.startsWith("@") && off < text.length - t.length + (t.match(/^@[\w.]+/)?.[0].length ?? 1)) return R("pyDecorator", text.length - t.length, text.length);
  if ((h = hitRe(text, off, /\b[fF][rR]?(["'])(?:\\.|(?!\1).)*\1/g))) return R("pyFstring", h.s, h.e);
  if ((h = hitRe(text, off, /->/g))) return R("pyHint", h.s, h.e);
  if (/^\s*(async\s+)?def\b/.test(text)) {
    if ((h = hitRe(text, off, /\*\*?\w+/g))) return R("pyArgs", h.s, h.e);
    if ((h = hitRe(text, off, /(?<=[\w)\]]\s*):(?=\s*[\w[])/g))) return R("pyHint", h.s, h.e);
  }
  if ((h = hitRe(text, off, /:\s*$/g)) && /^\s*(if|elif|else|for|while|def|class|with|try|except|finally|async)\b/.test(text)) return R("pyBlock", h.s, h.e);
  if ((h = hitRe(text, off, /[[{]/g)) || (h = hitRe(text, off, /[\]}]/g))) {
    if (/[[{][^\]}]*\bfor\b[^\]}]*\bin\b/.test(text)) return R("pyComp", h.s, h.e);
  }
  if ((h = hitRe(text, off, /(?<=\[[^\]]*):(?=[^\]]*\])/g))) return R("pySlice", h.s, h.e);
  const w = wordAt(text, off, /[A-Za-z_]\w*/g);
  if (!w) return null;
  if (w.w === "for" && /[[{(]\s*[^\]}]*\bfor\b/.test(text) && !/^\s*for\b/.test(text)) return R("pyComp", w.s, w.e);
  const MAP: Record<string, string | null> = { def: "pyDef", class: "pyClass", self: "pySelf", __init__: "pyInit", import: "pyImport", from: "pyImport", with: "pyWith", try: "pyTry", except: "pyTry", finally: "pyTry", raise: "pyTry", lambda: "pyLambda", None: "pyNone", True: "pyNone", False: "pyNone", async: "pyAsync", await: "pyAsync", __name__: "pyMain", __main__: "pyMain", for: "pyFor", in: "pyFor", if: "pyIf", elif: "pyIf", else: "pyIf", and: "pyBool", or: "pyBool", not: "pyBool", return: "pyReturn" };
  if (w.w === "as") return R(/^\s*with\b/.test(text) ? "pyWith" : "pyImport", w.s, w.e);
  if (w.w === "in" && !/\bfor\b/.test(text)) return null;
  const hitId = MAP[w.w];
  return hitId ? R(hitId, w.s, w.e) : null;
}

// ---- Dockerfile ----
function resolveDocker(text: string, off: number, lineNo: number, lines: string[]): Hit | null {
  if (/^\s*#/.test(text)) return null;
  // 前の行が \ で終わっていれば、RUN などの続きの行
  let head = lineNo - 1;
  while (head > 0 && /\\\s*$/.test(lines[head - 1] ?? "")) head--;
  const first = lines[head] ?? text;
  const ins = first.match(/^\s*([A-Za-z]+)/)?.[1]?.toUpperCase();
  const own = text.match(/^\s*([A-Za-z]+)/);
  if (head === lineNo - 1 && own && off < (own.index ?? 0) + own[0].length) {
    const M: Record<string, string | null> = { FROM: "dFrom", RUN: "dRun", COPY: "dCopy", ADD: "dAdd", ENV: "dEnv", ARG: "dArg", WORKDIR: "dWorkdir", CMD: "dCmd", ENTRYPOINT: "dEntrypoint", EXPOSE: "dExpose", USER: "dUser", LABEL: "dLabel", HEALTHCHECK: "dLabel", VOLUME: "dLabel", SHELL: "dLabel" };
    const id = M[(own[1] ?? "").toUpperCase()];
    return id ? R(id, own.index ?? 0, (own.index ?? 0) + own[0].length) : null;
  }
  let h;
  if (ins === "FROM" && (h = hitRe(text, off, /\bAS\s+[\w-]+/gi))) return R("dStage", h.s, h.e);
  if (ins === "COPY" && (h = hitRe(text, off, /--from=[\w-]+/g))) return R("dStage", h.s, h.e);
  if (ins === "RUN") return resolveSh(text, off, 0);
  if ((h = hitRe(text, off, /\$\{[^}]*\}|\$[A-Za-z_]\w*/g))) return R("dVar", h.s, h.e);
  if ((h = hitRe(text, off, /\\$/g))) return R("shCont", h.s, h.e);
  return null;
}

// ---- SQL ----
function resolveSql(text: string, off: number): Hit | null {
  let h;
  if ((h = hitRe(text, off, /-->\s*statement-breakpoint/g))) return R("sqlBreakpoint", h.s, h.e);
  if (/^\s*--/.test(text)) return null;
  if ((h = hitRe(text, off, /"[^"]*"/g))) return R("sqlQuoted", h.s, h.e);
  if ((h = hitRe(text, off, /\bON\s+(DELETE|UPDATE)\b(\s+(cascade|set null|restrict|no action|set default))?/gi))) return R("sqlOnDelete", h.s, h.e);
  if ((h = hitRe(text, off, /\bGENERATED\b.*?\bIDENTITY\b|\b(START WITH|INCREMENT BY|MINVALUE|MAXVALUE|CACHE)\b/gi))) return R("sqlIdentity", h.s, h.e);
  if ((h = hitRe(text, off, /\btimestamp(\s*\(\d+\))?(\s+with(out)?\s+time\s+zone)?|\b(text|integer|bigint|smallint|boolean|uuid|jsonb?|serial|bigserial|varchar(\(\d+\))?|real|double precision|numeric|date)\b/gi))) return R("sqlTypes", h.s, h.e);
  const w = wordAt(text, off, /[A-Za-z_]+/g);
  if (!w) return null;
  const up = w.w.toUpperCase();
  if (up === "KEY") return R(/FOREIGN\s+KEY/i.test(text.slice(Math.max(0, w.s - 10), w.e)) ? "sqlFk" : "sqlPk", w.s, w.e);
  if (up === "TYPE" || up === "ENUM") return R("sqlEnum", w.s, w.e);
  if (up === "INDEX") return R("sqlIndex", w.s, w.e);
  if (up === "CREATE") return R(/CREATE\s+TYPE/i.test(text) ? "sqlEnum" : /CREATE\s+(UNIQUE\s+)?INDEX/i.test(text) ? "sqlIndex" : "sqlCreate", w.s, w.e);
  if (up === "DELETE") return R(/\bDELETE\s+FROM\b/i.test(text) ? "sqlDelete" : "sqlOnDelete", w.s, w.e);
  if ((up === "RENAME" || up === "TO") && /\bRENAME\b/i.test(text)) return R("sqlRename", w.s, w.e);
  if ((up === "COMMENT" || up === "IS") && /\bCOMMENT\s+ON\b/i.test(text)) return R("sqlComment", w.s, w.e);
  const MAP: Record<string, string | null> = { TABLE: "sqlCreate", ALTER: "sqlAlter", ADD: "sqlAlter", COLUMN: "sqlAlter", DROP: "sqlAlter", PRIMARY: "sqlPk", FOREIGN: "sqlFk", REFERENCES: "sqlFk", NOT: "sqlNotNull", NULL: "sqlNotNull", DEFAULT: "sqlDefault", UNIQUE: "sqlUnique", CONSTRAINT: "sqlConstraint", SELECT: "sqlSelect", FROM: "sqlSelect", WHERE: "sqlSelect", INSERT: "sqlInsert", INTO: "sqlInsert", VALUES: "sqlInsert", UPDATE: "sqlUpdate", SET: "sqlUpdate", CASCADE: "sqlOnDelete" };
  return MAP[up] ? R(MAP[up], w.s, w.e) : null;
}

// ---- YAML（compose・GitLab CI・pnpm-workspace を含む）----
// その行のキーまでの、親のキーの並び（字下げから求める）
function yamlPath(lines: string[], lineNo: number): string[] {
  const keyOf = (l: string) => l.match(/^(\s*)(?:-\s+)?([^\s#:][^:#]*?):(\s|$)/);
  const indentOf = (l: string) => { const m = l.match(/^(\s*)(-\s+)?/)!; return m[1]!.length + (m[2] ? m[2].length : 0); };
  const path: string[] = [];
  let cur = indentOf(lines[lineNo - 1] ?? "");
  for (let i = lineNo - 2; i >= 0 && cur > 0; i--) {
    const l = lines[i] ?? "";
    if (!l.trim() || /^\s*#/.test(l)) continue;
    const ind = indentOf(l);
    const k = keyOf(l);
    if (ind < cur && k) { path.unshift((k[2] ?? "").trim()); cur = ind; }
    else if (ind < cur && /^\s*-\s/.test(l)) cur = ind;
  }
  return path;
}
function resolveYaml(kind: string, text: string, off: number, lineNo: number, lines: string[]): Hit | null {
  const cs = commentStart(text);
  if (cs >= 0 && off >= cs) return null;
  let h;
  if ((h = hitRe(text, off, /\$\{[^}]*\}|\$[A-Za-z_]\w*/g))) return R(kind === "gitlab" && /\bif:/.test(text) ? "gIf" : "yamlVar", h.s, h.e);
  if ((h = hitRe(text, off, /<<:|[&*][\w-]+/g))) return R("yamlAnchor", h.s, h.e);
  if ((h = hitRe(text, off, /:\s*[|>][-+]?\s*$/g))) return R("yamlBlock", h.s, h.e);
  if ((h = hitRe(text, off, /^\s*-(?=\s)/g))) return R("yamlList", h.s, h.e);
  // キーの上か
  const km = text.match(/^(\s*(?:-\s+)?)([^\s#:"'][^:#]*?|"[^"]*"|'[^']*'):(?=\s|$)/);
  if (km && off >= km[1]!.length && off < km[1]!.length + km[2]!.length + 1) {
    const key = km[2]!.replace(/^["']|["']$/g, "");
    const s = km[1]!.length;
    const e = s + km[2]!.length + 1;
    const parents = yamlPath(lines, lineNo);
    const top = parents.length === 0;
    const parent = parents.at(-1);
    if (kind === "compose") {
      if (top && key === "services") return R("cServices", s, e);
      if (top && key === "volumes") return R("cVolumes", s, e);
      if (top && (key === "networks")) return R("cNetworks", s, e);
      if (top && key === "name") return R("cName", s, e);
      if (parent === "build" && ["context", "dockerfile", "target", "args"].includes(key)) return R("cBuild", s, e);
      if (parent === "healthcheck") return R("cHealthSub", s, e);
      if (key === "condition") return R("cCondition", s, e);
      if (parents[0] === "networks" || parent === "networks") return R("cNetworks", s, e);
      const M: Record<string, string | null> = { image: "cImage", build: "cBuild", ports: "cPorts", environment: "cEnvironment", env_file: "cEnvFile", volumes: "cVolumes", depends_on: "cDependsOn", healthcheck: "cHealthcheck", profiles: "cProfiles", command: "cCommand", restart: "cRestart", cap_add: "cSecurity", cap_drop: "cSecurity", security_opt: "cSecurity", init: "cInit", networks: "cNetworks", name: "cName" };
      if (M[key]) return R(M[key], s, e);
      if (parents.length === 1 && parents[0] === "services") return R("cServices", s, e); // サービスの名前
    }
    if (kind === "gitlab") {
      const M: Record<string, string | null> = { stages: "gStages", stage: "gStage", image: "gImage", entrypoint: "gImage", script: "gScript", before_script: "gScript", after_script: "gScript", rules: "gRules", if: "gIf", changes: "gChanges", compare_to: "gChanges", paths: parent === "changes" ? "gChanges" : parent === "cache" ? "gCache" : "gArtifacts", when: "gWhen", needs: "gNeeds", variables: "gVariables", artifacts: "gArtifacts", reports: "gArtifacts", junit: "gArtifacts", cache: "gCache", key: parent === "cache" || parents.includes("cache") ? "gCache" : null, files: parents.includes("cache") ? "gCache" : null, services: "gServices", alias: "gServices", tags: "gTags", include: "gInclude", project: "gInclude", file: "gInclude", ref: "gInclude", component: "gInclude", inputs: "gInclude", extends: "gExtends", default: "gDefault", interruptible: "gInterruptible", resource_group: "gResourceGroup", id_tokens: "gIdTokens", aud: "gIdTokens", environment: "gEnvironment", allow_failure: "gAllowFailure", workflow: "gRules" };
      if (M[key]) return R(M[key], s, e);
      if (top) return R("gJob", s, e); // 予約されていない一番外のキーはジョブの名前
    }
    if (kind === "pnpmws" && key === "packages") return R("pnpmPackages", s, e);
    return R("yamlKey", s, e);
  }
  if ((h = hitRe(text, off, /"[^"]*"|'[^']*'/g))) return R("yamlStr", h.s, h.e);
  return null;
}

// ---- JSON（package.json・tsconfig.json）----
// その行のキーの親のキーの並び（括弧の入れ子から求める）
function jsonPath(lines: string[], lineNo: number): string[] {
  const path: string[] = [];
  let depth = 0;
  for (let i = lineNo - 2; i >= 0; i--) {
    const l = (lines[i] ?? "").replace(/"(?:\\.|[^"\\])*"/g, (m) => m.replace(/[{}[\]]/g, " "));
    for (let j = l.length - 1; j >= 0; j--) {
      const c = l[j];
      if (c === "}" || c === "]") depth++;
      else if (c === "{" || c === "[") {
        if (depth > 0) depth--;
        else {
          const k = (lines[i] ?? "").slice(0, j).match(/"([^"]+)"\s*:\s*$/);
          if (k) path.unshift(k[1]!);
          else if (j > 0 || i > 0) path.unshift("");
        }
      }
    }
  }
  return path.filter((x) => x !== "");
}
function resolveJson(kind: string, text: string, off: number, lineNo: number, lines: string[]): Hit | null {
  let h;
  if (kind === "pkg" && (h = hitRe(text, off, /"workspace:[^"]*"/g))) return R("pWorkspace", h.s, h.e);
  const km = hitRe(text, off, /"([^"]+)"\s*:/g);
  if (!km) return null;
  const key = km.m[1]!;
  const parents = jsonPath(lines, lineNo);
  const parent = parents.at(-1);
  if (kind === "pkg") {
    if (parent === "scripts") return R("pScriptName", km.s, km.e);
    if (parents.length) return null; // 依存の名前などは説明しない
    const M: Record<string, string | null> = { name: "pName", private: "pPrivate", type: "pType", scripts: "pScripts", dependencies: "pDeps", devDependencies: "pDevDeps", peerDependencies: "pDeps", packageManager: "pPackageManager", exports: "pExports", files: "pFiles", version: "pVersion" };
    const hitId = M[key];
    return hitId ? R(hitId, km.s, km.e) : null;
  }
  if (kind === "tsconfig") {
    const M: Record<string, string | null> = { extends: "tExtends", compilerOptions: "tCompilerOptions", include: "tInclude", exclude: "tInclude", strict: "tStrict", target: "tTarget", module: "tModule", moduleResolution: "tModuleResolution", lib: "tLib", jsx: "tJsx", paths: "tPaths", baseUrl: "tPaths", noEmit: "tNoEmit", isolatedModules: "tIsolatedModules", types: "tTypes", outDir: "tOutDir", rootDir: "tOutDir", skipLibCheck: "tSkipLibCheck", declaration: "tDeclaration", customConditions: "tCustomConditions", esModuleInterop: "tEsModuleInterop", resolveJsonModule: "tResolveJson", verbatimModuleSyntax: "tVerbatim" };
    if (parent === "paths") return R("tPaths", km.s, km.e);
    const hitId = M[key];
    return hitId ? R(hitId, km.s, km.e) : null;
  }
  if (has(`${kind}:${key}`)) return R(`${kind}:${key}`, km.s, km.e);
  return null;
}

// ---- TOML（mise.toml など）----
function resolveToml(kind: string, text: string, off: number): Hit | null {
  let h;
  if ((h = hitRe(text, off, /^\s*\[([\w.-]+)\]/g)) && has(`${kind}:${h.m[1]}`)) return R(`${kind}:${h.m[1]}`, h.s, h.e);
  if ((h = hitRe(text, off, /^\s*"?([\w.-]+)"?\s*(?==)/g)) && has(`${kind}:${h.m[1]}`)) return R(`${kind}:${h.m[1]}`, h.s, h.e);
  return null;
}

// ======== キーの場所とファイルの中の説明（辞書に無いキーにも出す）========
// YAML・JSON・TOML のキーの上なら { key, path: [親…, キー], comments: [ファイルの中の説明] } を返す
export function keyAt(path: string, lines: string[], lineNo: number, off: number): KeyInfo | null {
  const kind = otherLangOf(path);
  const text = lines[lineNo - 1] ?? "";
  if (!kind) return null;
  const yamlLike = ["yaml", "compose", "gitlab", "pnpmws"].includes(kind);
  const jsonLike = ["pkg", "tsconfig", "json", "renovate", "biome", "devcontainer", "launch", "cdk"].includes(kind);
  const tomlLike = ["toml", "mise"].includes(kind);
  let key: string;
  let parents: string[];
  let s: number;
  let e: number;
  if (yamlLike) {
    const km = text.match(/^(\s*(?:-\s+)?)([^\s#:"'][^:#]*?|"[^"]*"|'[^']*'):(?=\s|$)/);
    if (!km || off < km[1]!.length || off > km[1]!.length + km[2]!.length) return null;
    key = km[2]!.replace(/^["']|["']$/g, "");
    parents = yamlPath(lines, lineNo);
    s = km[1]!.length;
    e = s + km[2]!.length;
  } else if (jsonLike) {
    const km = hitRe(text, off, /"([^"]+)"\s*:/g);
    if (!km) return null;
    key = km.m[1]!;
    parents = jsonPath(lines, lineNo);
    s = km.s;
    e = km.e;
  } else if (tomlLike) {
    const km = hitRe(text, off, /^\s*"?([\w.-]+)"?\s*(?==)|^\s*\[([\w.-]+)\]/g);
    if (!km) return null;
    key = km.m[1] ?? km.m[2] ?? "";
    parents = [];
    if (km.m[1]) for (let i = lineNo - 2; i >= 0; i--) { const t = (lines[i] ?? "").match(/^\s*\[([\w.-]+)\]/); if (t) { parents = [t[1]!]; break; } }
    s = km.s;
    e = km.e;
  } else return null;

  // ファイルの中の説明: キーの直前のコメント行と、同じ行の後ろのコメント
  const comments: string[] = [];
  const isComment = yamlLike || tomlLike ? (l: string) => /^\s*#/.test(l) : (l: string) => /^\s*\/\//.test(l);
  const strip = yamlLike || tomlLike ? (l: string) => l.replace(/^\s*#+\s?/, "") : (l: string) => l.replace(/^\s*\/\/+\s?/, "");
  const above: string[] = [];
  for (let i = lineNo - 2; i >= 0 && above.length < 12 && isComment(lines[i] ?? ""); i--) above.unshift(strip(lines[i] ?? ""));
  if (above.join("").trim()) comments.push(above.join("\n").trim());
  const inline = yamlLike || tomlLike ? (() => { const c = commentStart(text); return c > 0 ? text.slice(c + 1).trim() : ""; })() : (text.match(/,?\s*\/\/\s?(.*)$/)?.[1] ?? "").trim();
  if (inline && !/^\/\//.test(text.trim())) comments.push(inline);
  // tools/config.json のように、"_comment_キー" で説明を持たせているファイル
  if (jsonLike) {
    const ck = lines.join("\n").match(new RegExp(`"_comment_${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`));
    if (ck) comments.push(ck[1]!.replace(/\\"/g, "\""));
  }
  return { key, path: [...parents, key], comments, start: s, end: e };
}

// ---- Markdown ----
function resolveMd(text: string, off: number): Hit | null {
  let h;
  if ((h = hitRe(text, off, /^#{1,6}(?=\s)/g))) return R("mdHeading", h.s, h.e);
  if ((h = hitRe(text, off, /^\s*(?:[-*]|\d+\.)(?=\s)/g))) return R("mdList", h.s, h.e);
  if ((h = hitRe(text, off, /^```\w*/g))) return R("mdCode", h.s, h.e);
  if ((h = hitRe(text, off, /\[[^\]]+\]\([^)]+\)/g))) return R("mdLink", h.s, h.e);
  if ((h = hitRe(text, off, /\*\*[^*]+\*\*/g))) return R("mdBold", h.s, h.e);
  if (/^\s*\|/.test(text) && (h = hitRe(text, off, /\|/g))) return R("mdTable", h.s, h.e);
  return null;
}

// path のファイルの lineNo 行目の off 文字目にある書き方。{ id, start, end } か null
export function resolveOther(path: string, lines: string[], lineNo: number, off: number): Hit | null {
  const kind = otherLangOf(path);
  const text = lines[lineNo - 1] ?? "";
  if (!kind || off < 0 || off >= text.length) return null;
  switch (kind) {
    case "sh": return resolveSh(text, off, lineNo);
    case "py": return resolvePy(text, off);
    case "docker": return resolveDocker(text, off, lineNo, lines);
    case "sql": return resolveSql(text, off);
    case "compose":
    case "gitlab":
    case "pnpmws":
    case "yaml": return resolveYaml(kind, text, off, lineNo, lines);
    case "pkg":
    case "tsconfig":
    case "renovate":
    case "biome":
    case "devcontainer":
    case "launch":
    case "cdk":
    case "json": return resolveJson(kind, text, off, lineNo, lines);
    case "mise":
    case "toml": return resolveToml(kind, text, off);
    case "md": return resolveMd(text, off);
    case "html": return resolveHtml(lines, lineNo, off);
    default: return null;
  }
}

// 値の上にマウスがあるとき、その値が入るキーの位置（{ line, col }）。キーの説明を「この値のキー」として出すのに使う。
// 同じ行の「キー: 値」の値、- で始まる並びの要素、| で始まる複数行の値の中の行は、上にあるキーを探す
export function ownerKeyPos(path: string, lines: string[], lineNo: number, off: number): { line: number; col: number } | null {
  const kind = otherLangOf(path) ?? "";
  const text = lines[lineNo - 1] ?? "";
  const yamlLike = ["yaml", "compose", "gitlab", "pnpmws"].includes(kind);
  const jsonLike = ["pkg", "tsconfig", "json", "renovate", "biome", "devcontainer", "launch", "cdk"].includes(kind);
  const tomlLike = ["toml", "mise"].includes(kind);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // 上の行から、owner というキーの行を探す
  const findUp = (owner: string, re: (o: string) => RegExp) => {
    for (let i = lineNo - 1; i >= 1; i--) {
      const m = (lines[i - 1] ?? "").match(re(esc(owner)));
      if (m) return { line: i, col: m[1]!.length };
    }
    return null;
  };
  if (yamlLike) {
    const km = text.match(/^(\s*(?:-\s+)?)([^\s#:"'][^:#]*?|"[^"]*"|'[^']*'):(?=\s|$)/);
    if (km && off > km[1]!.length + km[2]!.length) return { line: lineNo, col: km[1]!.length };
    if (km) return null;
    const owner = yamlPath(lines, lineNo).at(-1);
    return owner ? findUp(owner.replace(/^\[\d+\]$/, ""), (o) => new RegExp(`^(\\s*(?:-\\s+)?)["']?${o}["']?:(?=\\s|$)`)) : null;
  }
  if (jsonLike) {
    const last = [...text.matchAll(/"([^"]+)"\s*:/g)].filter((m) => m.index < off).at(-1);
    if (last) return { line: lineNo, col: last.index + 1 };
    const owner = jsonPath(lines, lineNo).at(-1);
    return owner ? findUp(owner, (o) => new RegExp(`^(\\s*")${o}"\\s*:`)) : null;
  }
  if (tomlLike) {
    const km = text.match(/^(\s*)"?[\w.-]+"?\s*=/);
    return km && off > text.indexOf("=") ? { line: lineNo, col: km[1]!.length } : null;
  }
  return null;
}

// Dockerfile・シェル・Python で、単語に説明が無いとき、その行の命令（行の最初の単語）の位置。
// 行の終わりが \ で続いている行は、続きの最初の行までさかのぼる
export function lineHeadPos(path: string, lines: string[], lineNo: number): { line: number; col: number } | null {
  const kind = otherLangOf(path) ?? "";
  if (!["docker", "sh", "py"].includes(kind)) return null;
  let n = lineNo;
  while (n > 1 && /\\\s*$/.test(lines[n - 2] ?? "")) n--;
  const t = lines[n - 1] ?? "";
  const col = t.search(/\S/);
  if (col < 0 || /^\s*#/.test(t)) return null;
  // シェルの行の先頭が変数の代入（A=1 cmd）なら、その後ろのコマンド
  const m = t.slice(col).match(/^(?:[A-Za-z_]\w*=\S*\s+)+/);
  return { line: n, col: col + (m ? m[0].length : 0) };
}


function regionAt(text: string, pos: number): { kind: string; s?: number; e?: number } | null {
  // コメント・script・style の中か
  for (const m of text.matchAll(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)) {
    if (pos < m.index) break;
    const end = m.index + m[0].length;
    if (pos >= end) continue;
    if (m[0].startsWith("<!--")) return { kind: "comment", s: m.index, e: end };
    const openEnd = m[0].indexOf(">") + 1;
    const closeStart = m[0].lastIndexOf("</");
    if (pos >= m.index + openEnd && pos < m.index + closeStart) return { kind: m[1]!.toLowerCase() === "script" ? "scriptBody" : "styleBody" };
    break; // <script …> や </script> のタグの上
  }
  return null;
}
function resolveHtml(lines: string[], lineNo: number, off: number): Hit | null {
  const text = lines.join("\n");
  const lineStart = lines.slice(0, lineNo - 1).reduce((n, l) => n + l.length + 1, 0);
  const pos = lineStart + off;
  const r = regionAt(text, pos);
  if (r?.kind === "comment") {
    // 印（<!-- と -->）の上だけ
    return pos < r.s! + 4 || pos >= r.e! - 3 ? { id: "html:comment", start: off, end: off + 1 } : null;
  }
  if (r) return { id: `html:${r.kind}`, start: 0, end: 0 };
  // 前の < と次の > を探して、タグの中かを見る
  const lt = text.lastIndexOf("<", pos);
  const gtBefore = text.lastIndexOf(">", pos - 1);
  const inTag = lt >= 0 && lt > gtBefore && text.indexOf(">", lt) >= pos;
  if (!inTag) return text[pos]?.trim() ? { id: "html:text", start: off, end: off + 1 } : null;
  const gt = text.indexOf(">", lt);
  const tag = text.slice(lt, gt + 1);
  const rel = pos - lt;
  if (/^<!doctype/i.test(tag)) return { id: "html:doctype", start: off, end: off + 1 };
  const nm = tag.match(/^<\/?([A-Za-z][\w-]*)/);
  if (!nm) return null;
  const tagName = nm[1]!;
  const nameStart = tag.indexOf(tagName);
  // < > </ /> の印
  if (rel < nameStart || rel >= tag.length - (tag.endsWith("/>") ? 2 : 1)) return { id: "html:tagMark", start: off, end: off + 1 };
  const name = tagName.toLowerCase();
  if (rel < nameStart + tagName.length) return { id: has(`html:tag:${name}`) ? `html:tag:${name}` : "html:tagAny", start: off, end: off + 1 };
  // 属性: 名前、= 、値（"" の中）
  for (const m of tag.matchAll(/([^\s=/>"']+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/g)) {
    if (m.index < nameStart + tagName.length) continue;
    const s = m.index;
    const e = s + m[0].length;
    if (rel < s || rel >= e) continue;
    const a = m[1]!.toLowerCase();
    const id = has(`html:attr:${a}`) ? `html:attr:${a}` : a.startsWith("data-") ? "html:attr:data" : a.startsWith("aria-") ? "html:attr:aria" : /^on[a-z]+$/.test(a) ? "html:attr:on" : "html:attr:any";
    return { id, start: off, end: off + 1, value: rel >= s + m[1]!.length ? a : "" };
  }
  return { id: "html:tagMark", start: off, end: off + 1 };
}


/** ホバーに出す文法の解説。ofLine は「この行の命令」、valueOf は属性などの値の上のとき、その名前 */
export type OtherSyntax = OtherEntry & { id: string | null; group?: string; snippet: string; ofLine: boolean; valueOf: string };

const groupOf = new Map(OTHER_GROUPS.flatMap((g) => Object.keys(g.entries).map((k) => [k, g.label] as const)));

/** 行（1 から）と桁（0 から）の、文法の解説とキーの情報 */
export type OtherResult = { syntax: OtherSyntax | null; key: KeyInfo | null };

export function otherAt(path: string, lines: string[], line: number, col: number): OtherResult {
  if (!otherLangOf(path)) return { syntax: null, key: null };
  let r = resolveOther(path, lines, line, col);
  const text = (lines[line - 1] ?? "").trim();
  const snippet = text.length > 100 ? `${text.slice(0, 100)}…` : text;
  let key = keyAt(path, lines, line, col);
  // 値の上なら、その値が入るキーの説明を出す（「この値のキー」として）
  if (!key) {
    const kp = ownerKeyPos(path, lines, line, col);
    const k = kp && keyAt(path, lines, kp.line, kp.col);
    if (kp && k) {
      key = { ...k, value: true, keyLine: kp.line };
      if (!r || r.id === "yamlKey") r = resolveOther(path, lines, kp.line, kp.col);
    }
  }
  // Dockerfile・シェル・Python で単語に説明が無ければ、その行の命令の説明を出す
  let ofLine = false;
  if (!r && !key) {
    const hp = lineHeadPos(path, lines, line);
    if (hp && !(hp.line === line && hp.col === col)) {
      r = resolveOther(path, lines, hp.line, hp.col);
      ofLine = !!r;
    }
  }
  const id = r ? canon(r.id) : null;
  const e = id ? ALL[id] : undefined;
  let syntax: OtherSyntax | null = id && e ? { ...e, id, group: groupOf.get(id), snippet, ofLine, valueOf: r?.value ?? "" } : null;
  // シェルで辞書に無いコマンドの行は、コマンドの行の読み方を出す
  if (!syntax && !key && otherLangOf(path) === "sh") {
    const hp = lineHeadPos(path, lines, line);
    const cmd = hp ? ((lines[hp.line - 1] ?? "").slice(hp.col).match(/^[^\s;|&]+/)?.[0] ?? "") : "";
    if (cmd) {
      syntax = {
        id: null,
        title: `${cmd}（コマンド）`,
        desc: `この行は ${cmd} というコマンド（プログラム）を動かす。行の最初の単語が動かすコマンドの名前で、後ろに続く単語は、そのコマンドに渡す引数（ファイル名や設定）。`,
        example: "pip3 install -r requirements.txt\n# pip3 … コマンドの名前\n# install … pip3 にさせること\n# -r requirements.txt … オプション（-r）と、その値",
        note: "- や -- で始まる単語はオプション（動き方の指定）。コマンドの詳しい使い方は、ターミナルで「コマンド名 --help」と打つと出る。",
        snippet,
        ofLine: true,
        valueOf: "",
      };
    }
  }
  // 一般的な「キー: 値」の説明しか無いときは、キーの情報のほうを主に出す
  return { syntax: key && syntax?.id === "yamlKey" ? null : syntax, key };
}
