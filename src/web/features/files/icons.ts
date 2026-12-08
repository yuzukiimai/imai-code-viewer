// ファイル・フォルダのアイコン。VS Code の拡張 Material Icon Theme と同じものを、同じ選び方で出す。
// アイコンと対応表は public/icons/（scripts/import-icons.ts で取り込む）。対応表は初めて要るときに 1 回だけ読む。
// 選び方: ファイル名 → 拡張子（長いもの優先。test.ts は ts より先）→ 言語 → ふつうのファイル。
//         フォルダは名前で選び、開いているときは開いたアイコン。
import { useEffect, useState } from "preact/hooks";

export type IconMap = {
  file: string;
  folder: string;
  folderExpanded: string;
  fileNames: Record<string, string>;
  fileExtensions: Record<string, string>;
  folderNames: Record<string, string>;
  folderNamesExpanded: Record<string, string>;
  languageIds: Record<string, string>;
};

const BASE = "/icons";

/** 拡張子から言語を決める（対応表の languageIds は VS Code の言語の名前で引くため） */
const LANG_BY_EXT: Record<string, string> = {
  ts: "typescript", mts: "typescript", cts: "typescript", js: "javascript", cjs: "javascript", mjs: "javascript", jsx: "javascriptreact",
  tsx: "typescriptreact", json: "json", jsonc: "jsonc", md: "markdown", yml: "yaml", yaml: "yaml", sh: "shellscript", bash: "shellscript",
  zsh: "shellscript", py: "python", sql: "sql", html: "html", css: "css", toml: "toml", xml: "xml", txt: "plaintext", csv: "csv", svg: "svg",
  ini: "ini", log: "log", go: "go", rs: "rust", java: "java", kt: "kotlin", rb: "ruby", php: "php", c: "c", h: "c", cpp: "cpp", cs: "csharp",
  swift: "swift", vue: "vue", svelte: "svelte",
};
const LANG_BY_NAME: Record<string, string> = {
  "compose.yaml": "dockercompose", "compose.yml": "dockercompose", "docker-compose.yml": "dockercompose", "docker-compose.yaml": "dockercompose",
  makefile: "makefile",
};

/** 名前とアイコンのファイル名の対応表から、アイコンのファイル名を選ぶ */
export function iconFile(m: IconMap, path: string, kind: "file" | "folder", open = false): string {
  // 対応表には CLAUDE.md のように大文字の名前もあるので、そのままでも、小文字にしても探す
  const raw = path.replace(/\/$/, "").split("/").at(-1) ?? "";
  const name = raw.toLowerCase();
  if (kind === "folder") {
    const t = open ? m.folderNamesExpanded : m.folderNames;
    return t[raw] ?? t[name] ?? (open ? m.folderExpanded : m.folder);
  }
  const byName = m.fileNames[raw] ?? m.fileNames[name];
  if (byName) return byName;
  const parts = name.split(".");
  for (let i = 1; i < parts.length; i++) {
    const hit = m.fileExtensions[parts.slice(i).join(".")];
    if (hit) return hit;
  }
  const lang = LANG_BY_NAME[name] ?? (/^dockerfile/.test(name) ? "dockerfile" : LANG_BY_EXT[parts.length > 1 ? parts.at(-1)! : ""]);
  return (lang && m.languageIds[lang]) || m.file;
}

let loading: Promise<IconMap | null> | null = null;
let loaded: IconMap | null = null;

function loadIconMap(): Promise<IconMap | null> {
  loading ??= fetch(`${BASE}/icon-map.json`)
    .then((r) => (r.ok ? (r.json() as Promise<IconMap>) : null))
    .catch(() => null)
    .then((m) => (loaded = m));
  return loading;
}

/** 対応表。読み終わるまでと、読めなかったときは null */
export function useIconMap(): IconMap | null {
  const [m, setM] = useState(loaded);
  useEffect(() => {
    if (!m) loadIconMap().then(setM);
  }, []);
  return m;
}

export const iconUrl = (file: string) => `${BASE}/svg/${encodeURIComponent(file)}`;
