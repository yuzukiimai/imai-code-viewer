// 定義へ移動・実装へ移動・参照を探す、の結果を持つ。Workspace で 1 つだけ作り、context で配る。
// - 定義が 1 つで開けるファイルなら、すぐそこへ移る（ブラウザの「戻る」で戻れる）
// - 定義がいくつもあるとき・開けないファイル（ライブラリなど）のとき・参照は、左の「参照」タブに並べる
// - 呼び出し階層（呼び出し元・呼び出し先）も、左の「参照」タブに木の形で出す
import { useState } from "preact/hooks";
import type { CallDir, CallsResult, NavResult } from "../../../shared/types.ts";
import { api, type NavKind } from "../../api/client.ts";
import { isTestPath } from "../viewer/FileBar.tsx";

export type NavPanelState =
  | { kind: NavKind; loading: boolean; result?: NavResult; error?: string }
  | { kind: "calls"; dir: CallDir; at: { path: string; line: number; col: number }; loading: boolean; result?: CallsResult; error?: string };

const KIND_LABEL: Record<NavKind, string> = { definition: "定義", implementation: "実装", references: "参照" };
export const kindLabel = (k: NavKind) => KIND_LABEL[k];

export function useNav(id: string, openFile: (path: string, lines: { start: number; end: number }) => void, showPanel: () => void) {
  const [panel, setPanel] = useState<NavPanelState | null>(null);
  const [flash, setFlash] = useState("");

  const say = (text: string, ms = 3000) => {
    setFlash(text);
    setTimeout(() => setFlash((t) => (t === text ? "" : t)), ms);
  };

  /** 定義が interface のメソッドなら、中身のある実装を返す（テストの偽物は数えない）。無ければ null */
  async function implsOf(path: string, line: number, col: number, def: { path: string; line: number }) {
    try {
      const r = await api.nav(id, "implementation", path, line, col);
      const impls = r.locations.filter((l) => l.inProject && !isTestPath(l.path) && !(l.path === def.path && l.line === def.line));
      return impls.length ? { r, impls } : null;
    } catch {
      return null;
    }
  }

  /** raw: interface の定義で止まる（実装へ飛ばない） */
  async function go(kind: NavKind, path: string, line: number, col: number, raw = false) {
    if (kind === "references") {
      setPanel({ kind, loading: true });
      showPanel();
    } else say(`${KIND_LABEL[kind]}を探しています…`);
    try {
      const r = await api.nav(id, kind, path, line, col);
      const locs = r.locations;
      if (kind !== "references") {
        if (!locs.length) {
          say(`「${r.word}」の${KIND_LABEL[kind]}が見つかりませんでした${r.error ? `（${r.error}）` : ""}`);
          return;
        }
        // もう定義の上に居るなら、使っている所を出す
        if (kind === "definition" && locs.length === 1 && locs[0]!.path === path && locs[0]!.line === line) {
          say(`ここが「${r.word}」の定義です。使っている所を出します`);
          return go("references", path, line, col);
        }
        // interface のメソッドなら、中身のある実装へ（1 つならすぐ移り、いくつもあれば一覧）
        if (kind === "definition" && !raw && locs.length === 1 && locs[0]!.inProject && r.by === "lsp") {
          const im = await implsOf(path, line, col, locs[0]!);
          if (im?.impls.length === 1) {
            const d = im.impls[0]!;
            say(`「${r.word}」は interface のメソッドで、そこには中身がありません。実際に動く実装（${d.path.split("/").at(-1)}）へ移動しました。interface を見るときは、右クリック →「interface の定義へ移動」`, 8000);
            openFile(d.path, { start: d.line, end: d.line });
            return;
          }
          if (im && im.impls.length > 1) {
            setFlash("");
            showPanel();
            setPanel({ kind: "implementation", loading: false, result: { ...im.r, locations: [locs[0]!, ...im.impls] } });
            return;
          }
        }
        // フォルダの中の定義が 1 つなら、すぐ移る（文字の検索で見つけたものでも）
        if (locs.length === 1 && locs[0]!.inProject) {
          if (r.by === "lsp") setFlash("");
          else say(`「${r.word}」の${KIND_LABEL[kind]}を、文字の検索で見つけました（言語サーバーが無いため、違うことがあります）`, 5000);
          openFile(locs[0]!.path, { start: locs[0]!.line, end: locs[0]!.line });
          return;
        }
        setFlash("");
        showPanel();
      }
      setPanel({ kind, loading: false, result: r });
    } catch (e) {
      if (kind === "references") setPanel({ kind, loading: false, error: (e as Error).message });
      else say((e as Error).message);
    }
  }

  /** 呼び出し階層の、一番上の段を読む */
  async function calls(dir: CallDir, path: string, line: number, col: number) {
    const at = { path, line, col };
    setPanel({ kind: "calls", dir, at, loading: true });
    showPanel();
    try {
      const result = await api.calls(id, path, line, col, dir);
      setPanel((p) => (p?.kind === "calls" && p.at === at && p.dir === dir ? { ...p, loading: false, result } : p));
    } catch (e) {
      setPanel((p) => (p?.kind === "calls" && p.at === at && p.dir === dir ? { ...p, loading: false, error: (e as Error).message } : p));
    }
  }

  return { panel, flash, go, calls, say, clear: () => setPanel(null) };
}
