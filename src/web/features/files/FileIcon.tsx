// ファイル・フォルダのアイコン。対応表を読めないとき（読み込み中や、icons/ が無いとき）は、拡張子の文字の札を出す。
import { iconFile, iconUrl, useIconMap } from "./icons.ts";

type Props = { path: string; kind?: "file" | "folder"; open?: boolean };

export function FileIcon({ path, kind = "file", open = false }: Props) {
  const m = useIconMap();
  if (m) return <img class="ficon" src={iconUrl(iconFile(m, path, kind, open))} alt="" aria-hidden="true" draggable={false} />;
  if (kind === "folder") return <span class="ficon fallback">{open ? "▾" : "▸"}</span>;
  const name = path.split("/").at(-1) ?? "";
  const ext = name.includes(".") ? name.split(".").at(-1)!.slice(0, 4).toUpperCase() : "";
  return <span class="ficon fallback">{ext || "・"}</span>;
}
