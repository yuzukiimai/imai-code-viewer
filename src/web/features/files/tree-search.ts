// 左のツリーの検索欄で探すもの: ファイル名（飛び飛びでも当たる）と、関数・クラス・型などの名前（言語サーバー。無い言語は文字の検索）。
// ⌘P・⌘K は、この欄へ移る（TREE_SEARCH_EVENT）。
// - 名前は、空白で区切った言葉が順不同で全部当たるものにする（一番長い言葉で探し、残りで絞る）
import { useEffect, useMemo, useState } from "preact/hooks";
import type { SymbolHit, SymbolResult } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { fuzzySearch, type FuzzyHit } from "../../lib/fuzzy.ts";
import { useWorkspace } from "../workspace/context.ts";

/** ツリーの検索欄へ移る。detail が文字なら、それを入れる（null なら今の文字のまま） */
export const TREE_SEARCH_EVENT = "icv-tree-search";
export const focusTreeSearch = (text: string | null = null) => dispatchEvent(new CustomEvent(TREE_SEARCH_EVENT, { detail: text }));

const DEBOUNCE_MS = 200;
const FILE_LIMIT = 100;
const SYMBOL_LIMIT = 100;

export type TreeSearch = {
  files: FuzzyHit[];
  symbols: SymbolHit[];
  /** 名前を探している途中 */
  busy: boolean;
  error: string;
  /** 一部の言語を、文字の検索で探した */
  byText: boolean;
};

export function useTreeSearch(query: string): TreeSearch {
  const ws = useWorkspace();
  const q = query.trim();
  // ツリーに出していれば、外したファイルも探す
  const all = useMemo(() => (ws.ignored.files.length ? [...ws.files, ...ws.ignored.files] : ws.files), [ws.files, ws.ignored.files]);
  const files = useMemo(() => (q ? fuzzySearch(q, all, FILE_LIMIT) : []), [q, all]);
  const [res, setRes] = useState<(SymbolResult & { q: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!q) {
      setRes(null);
      setBusy(false);
      return;
    }
    let alive = true;
    const t = setTimeout(() => {
      const key = q.split(/\s+/).sort((a, b) => b.length - a.length)[0] ?? "";
      setBusy(true);
      api
        .symbols(ws.id, key)
        .then((r) => alive && (setRes({ ...r, q }), setError("")))
        .catch((e) => alive && setError(e.message))
        .finally(() => alive && setBusy(false));
    }, DEBOUNCE_MS);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, ws.id]);

  const symbols = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (res?.symbols ?? [])
      .filter((h) => {
        const hay = `${h.name} ${h.container ?? ""} ${h.path}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .slice(0, SYMBOL_LIMIT);
  }, [res, q]);

  return { files, symbols, busy: busy || (!!q && res?.q !== q && !error), error, byText: !!res?.by.includes("text") };
}
