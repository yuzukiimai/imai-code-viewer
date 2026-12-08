// ファイルのアイコン（VS Code の拡張 Material Icon Theme、MIT ライセンス）を取り込む。
//   node scripts/import-icons.ts <取り込み元のフォルダ> [版]
// 取り込み元は、次のどちらかの形のフォルダ。
//   - VS Code の拡張: ~/.vscode/extensions/pkief.material-icon-theme-<版>/（dist/material-icons.json, icons/*.svg, LICENSE）
//   - 書き出し済みの icons/（material-icons.json, svg/*.svg, LICENSE.txt）
// 書き出す先: src/web/public/icons/
//   icon-map.json  名前・拡張子・言語 → SVG のファイル名（画面はこれだけを読む）
//   svg/           暗い配色で使う SVG だけ
//   LICENSE        元のライセンス
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const src = resolve(process.argv[2] ?? "");
const version = process.argv[3] ?? "";
const pick = (...ps: string[]) => ps.map((p) => join(src, p)).find((p) => existsSync(p));
const mapFile = pick("dist/material-icons.json", "material-icons.json");
const svgDir = pick("icons", "svg");
const license = pick("LICENSE", "LICENSE.txt", "LICENSE.md");
if (!mapFile || !svgDir || !license) {
  console.error("取り込み元に material-icons.json・SVG のフォルダ・LICENSE が見つかりません");
  process.exit(1);
}

type Defs = Record<string, { iconPath: string }>;
const m = JSON.parse(readFileSync(mapFile, "utf8")) as Record<string, unknown> & { iconDefinitions: Defs };
const fileOf = (name: string) => basename(m.iconDefinitions[name]?.iconPath ?? "");
const used = new Set<string>();
const conv = (table: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries((table ?? {}) as Record<string, string>)) {
    const f = fileOf(v);
    if (f) {
      out[k] = f;
      used.add(f);
    }
  }
  return out;
};
const one = (name: unknown) => {
  const f = fileOf(String(name));
  used.add(f);
  return f;
};

const out = {
  source: `Material Icon Theme${version ? ` ${version}` : ""}`,
  file: one(m.file),
  folder: one(m.folder),
  folderExpanded: one(m.folderExpanded),
  fileNames: conv(m.fileNames),
  fileExtensions: conv(m.fileExtensions),
  folderNames: conv(m.folderNames),
  folderNamesExpanded: conv(m.folderNamesExpanded),
  languageIds: conv(m.languageIds),
};

const dest = resolve(import.meta.dirname, "../src/web/public/icons");
rmSync(dest, { recursive: true, force: true });
mkdirSync(join(dest, "svg"), { recursive: true });
let n = 0;
for (const f of used) {
  if (!existsSync(join(svgDir, f))) continue;
  copyFileSync(join(svgDir, f), join(dest, "svg", f));
  n++;
}
writeFileSync(join(dest, "icon-map.json"), JSON.stringify(out));
copyFileSync(license, join(dest, "LICENSE"));
console.log(`${n} 個の SVG と対応表を ${dest} に書きました`);
