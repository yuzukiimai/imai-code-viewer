// 左のファイルツリー。上の欄に文字を入れると、パスにその文字を含むファイルだけにする。
// - 開いているファイルのフォルダは、自動で開く。開け閉めしたフォルダは覚える（プロジェクトごと）
// - 「すべて開く」「すべて閉じる」。差分があれば「変わったファイルだけ」で、変わったファイルだけの木にする
// - フォルダの中身は、開いているときだけ作る（大きなリポジトリでも重くしないため）
// - 読んだファイルは薄く出し ✓ を付ける。フォルダには「読んだ数/ファイル数」
// - 未解決の質問の数を、ファイルにもフォルダ（中の合計）にも出す
// - 日本語訳: 訳のあるファイルに「訳」（作っている途中は「訳…」、古いものは「訳 古」）、フォルダには訳のある数
// - 「機能で絞る」で、その機能のファイルだけの木にし、上に読む順を出す（feature-scope/）
// - 比べる元から変わったファイルには A・M・R の印、その中のファイルが変わったフォルダには点を出す
import { PIN_EVENT } from "../workspace/panes.ts";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { REVEAL_DIR_EVENT } from "../../lib/handoff.ts";
import { MOD } from "../../lib/platform.ts";
import { useStored } from "../../lib/stored.ts";
import { useWorkspace } from "../workspace/context.ts";
import { FileIcon } from "./FileIcon.tsx";
import { FeatureMenu, ReadOrder } from "../feature-scope/FeatureMenu.tsx";
import { buildTree, type TreeNode } from "./tree.ts";
import { TREE_SEARCH_EVENT, useTreeSearch } from "./tree-search.ts";

/** 当たった文字を太字にする */
function Highlighted({ text, positions }: { text: string; positions: number[] }) {
  const set = new Set(positions);
  return <>{[...text].map((ch, i) => (set.has(i) ? <b key={i}>{ch}</b> : ch))}</>;
}

type DirCount = { read: number; total: number; ja: number; questions: number };
type Shared = {
  current: string | null;
  /** ファイルの未解決の質問の数 */
  counts: Map<string, number>;
  /** フォルダのパス → 中のファイルの数（読んだ・訳のある・質問） */
  dirCounts: Map<string, DirCount>;
  /** 中のファイルが変わったフォルダ */
  changedDirs: Set<string>;
  open: Set<string>;
  toggle: (path: string) => void;
};

const CHANGE_MARK = { added: "A", modified: "M", deleted: "D", renamed: "R" } as const;
const JA_MARK = { done: ["訳", "日本語訳あり"], stale: ["訳 古", "ファイルが変わったので、訳が古い"], pending: ["訳…", "日本語訳を作っています"], error: ["訳 ⚠", "日本語訳を作れませんでした"] } as const;

const dirsOf = (path: string) => {
  const parts = path.split("/");
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
};

/** フォルダごとに、読んだファイル・訳のあるファイル・未解決の質問の数を数える */
function countDirs(files: string[], reads: Record<string, string>, ja: Record<string, string>, counts: Map<string, number>): Map<string, DirCount> {
  const m = new Map<string, DirCount>();
  for (const f of files) {
    for (const dir of dirsOf(f)) {
      const c = m.get(dir) ?? { read: 0, total: 0, ja: 0, questions: 0 };
      c.total++;
      if (reads[f]) c.read++;
      if (ja[f] === "done") c.ja++;
      c.questions += counts.get(f) ?? 0;
      m.set(dir, c);
    }
  }
  return m;
}

/** ファイルの行の右の印（質問の数・訳・読んだ・変わった） */
function FileMarks({ path, n }: { path: string; n: number | undefined }) {
  const ws = useWorkspace();
  const ch = ws.changedFiles.get(path);
  const ja = ws.jaStates[path];
  return (
    <>
      {n ? (
        <span class="count" title="未解決の質問">
          {n}
        </span>
      ) : null}
      {ja && (
        <span class={`ja-mark ${ja}`} title={JA_MARK[ja][1]}>
          {JA_MARK[ja][0]}
        </span>
      )}
      {ws.reads[path] && (
        <span class="read-mark" title="読んだ">
          ✓
        </span>
      )}
      {ch && (
        <span class={`chg-mark ${ch.status}`} title={`比べる元から ${ch.added} 行足し、${ch.removed} 行消した`}>
          {CHANGE_MARK[ch.status]}
        </span>
      )}
    </>
  );
}

function FileRow({ node, depth, s }: { node: TreeNode; depth: number; s: Shared }) {
  const ws = useWorkspace();
  return (
    <button
      class={`tree-row ${s.current === node.path ? "current" : ""} ${ws.reads[node.path] ? "read" : ""}`}
      style={{ "--depth": depth }}
      onClick={() => (s.current === node.path ? dispatchEvent(new CustomEvent(PIN_EVENT, { detail: node.path })) : ws.openFile(node.path))}
      onDblClick={() => dispatchEvent(new CustomEvent(PIN_EVENT, { detail: node.path }))}
      title={[node.path, ws.layout.fileRule(node.path)].filter(Boolean).join("\n")}
    >
      <span class="chev" />
      <FileIcon path={node.path} />
      <span class="name">{node.name}</span>
      <FileMarks path={node.path} n={s.counts.get(node.path)} />
    </button>
  );
}

function FolderRow({ node, depth, s }: { node: TreeNode; depth: number; s: Shared }) {
  const ws = useWorkspace();
  const open = s.open.has(node.path);
  // フォルダの役目（置き場所）。中のファイルのパスで決める
  const layer = ws.layout.layerOf(`${node.path}/_`);
  const c = s.dirCounts.get(node.path);
  return (
    <div>
      <button class="tree-row folder" data-dir={node.path} style={{ "--depth": depth }} aria-expanded={open} onClick={() => s.toggle(node.path)} title={layer ? `${node.path}/\n${layer.name}: ${layer.desc}` : node.path}>
        <span class="chev">›</span>
        <FileIcon path={node.path} kind="folder" open={open} />
        <span class="name">{node.name}</span>
        {c && c.questions > 0 && (
          <span class="count" title="中の未解決の質問">
            {c.questions}
          </span>
        )}
        {c && c.ja > 0 && (
          <span class="ja-count" title="日本語訳のあるファイルの数">
            訳 {c.ja}
          </span>
        )}
        {c && c.read > 0 && (
          <span class={`read-count ${c.read === c.total ? "done" : ""}`} title="読んだファイルの数 / ファイルの数">
            {c.read}/{c.total}
          </span>
        )}
        {s.changedDirs.has(node.path) && <span class="chg-dot" title="中のファイルが変わった" />}
      </button>
      {open && node.children!.map((ch) => <Node key={ch.path} node={ch} depth={depth + 1} s={s} />)}
    </div>
  );
}

function Node({ node, depth, s }: { node: TreeNode; depth: number; s: Shared }) {
  return node.children ? <FolderRow node={node} depth={depth} s={s} /> : <FileRow node={node} depth={depth} s={s} />;
}

export function FileTree({ current }: { current: string | null }) {
  const ws = useWorkspace();
  const [filter, setFilter] = useState("");
  const [onlyChanged, setOnlyChanged] = useStored("icv.treeOnlyChanged", (raw) => raw === "1", (v) => (v ? "1" : "0"));
  const [openList, setOpenList] = useStored<string[]>(
    `icv.treeOpen.${ws.id}`,
    (raw) => {
      try {
        const v = JSON.parse(raw ?? "[]");
        return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
      } catch {
        return [];
      }
    },
    (v) => JSON.stringify(v),
  );
  const open = useMemo(() => new Set(openList), [openList]);
  const changedOnly = onlyChanged && ws.changedFiles.size > 0;
  const featureFiles = useMemo(() => (ws.feature ? new Set(ws.feature.files) : null), [ws.feature]);
  const base = useMemo(
    () => ws.files.filter((p) => (!changedOnly || ws.changedFiles.has(p)) && (!featureFiles || featureFiles.has(p))),
    [ws.files, ws.changedFiles, changedOnly, featureFiles],
  );
  /** 機能・変わったファイルで絞っているか。絞ったら中のフォルダを開く（あとから閉じられる） */
  const narrowed = changedOnly || !!featureFiles;
  // 検索は、機能・変わったファイルの絞りに関係なく、全部のファイルから探す（ファイル名と、関数・型などの名前）
  const found = useTreeSearch(filter);
  /** ↑↓ で選んでいる結果（ファイル → 名前の順に数える） */
  const [kb, setKb] = useState(0);
  useEffect(() => setKb(0), [filter]);
  const hitCount = found.files.length + found.symbols.length;
  const openHit = (i: number) => {
    const fh = found.files[i];
    if (fh) return ws.openFile(fh.path);
    const sh = found.symbols[i - found.files.length];
    if (sh) ws.openFile(sh.path, { start: sh.line, end: sh.line });
  };
  const inputRef = useRef<HTMLInputElement>(null);
  // ⌘P・⌘K: この欄へ移る
  useEffect(() => {
    const on = (e: Event) => {
      const text = (e as CustomEvent<string | null>).detail;
      if (typeof text === "string" && text) setFilter(text);
      requestAnimationFrame(() => (inputRef.current?.focus(), inputRef.current?.select()));
    };
    addEventListener(TREE_SEARCH_EVENT, on);
    return () => removeEventListener(TREE_SEARCH_EVENT, on);
  }, []);
  useEffect(() => {
    bodyRef.current?.querySelector(".tree-row.kb")?.scrollIntoView({ block: "nearest" });
  }, [kb]);
  const tree = useMemo(() => buildTree(base, ws.feature?.order.map((o) => o.path)), [base, ws.feature]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of ws.threads) if (t.path && !t.resolved) m.set(t.path, (m.get(t.path) ?? 0) + 1);
    return m;
  }, [ws.threads]);
  const dirCounts = useMemo(() => countDirs(ws.files, ws.reads, ws.jaStates, counts), [ws.files, ws.reads, ws.jaStates, counts]);
  const changedDirs = useMemo(() => new Set([...ws.changedFiles.keys()].flatMap(dirsOf)), [ws.changedFiles]);
  const allDirs = useMemo(() => [...new Set(base.flatMap(dirsOf))], [base]);
  /** 絞っている間の、フォルダの開け閉め（絞りを変えたら、全部開き直す） */
  const [narrowOpen, setNarrowOpen] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (narrowed) setNarrowOpen(new Set(allDirs));
  }, [narrowed, ws.feature?.id, changedOnly, allDirs.length]);

  // 開いたファイルのフォルダは開く
  useEffect(() => {
    if (!current) return;
    const need = dirsOf(current).filter((d) => !open.has(d));
    if (need.length) setOpenList([...openList, ...need]);
  }, [current]);

  // Markdown のフォルダへのリンク: そのフォルダまで開いて、見えるところへ動かして光らせる
  const openRef = useRef({ openList, setOpenList });
  openRef.current = { openList, setOpenList };
  useEffect(() => {
    const reveal = (e: Event) => {
      const dir = (e as CustomEvent<string>).detail;
      const { openList: cur, setOpenList: set } = openRef.current;
      const need = [...dirsOf(`${dir}/x`)].filter((d) => !cur.includes(d));
      setFilter("");
      setOnlyChanged(false);
      ws.setFeature(null);
      if (need.length) set([...cur, ...need]);
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const el = document.querySelector<HTMLElement>(`.tree-row.folder[data-dir="${CSS.escape(dir)}"]`);
          if (!el) return;
          el.scrollIntoView({ block: "center" });
          el.animate([{ background: "#bd93f966" }, { background: "transparent" }], 1600);
        }),
      );
    };
    addEventListener(REVEAL_DIR_EVENT, reveal);
    return () => removeEventListener(REVEAL_DIR_EVENT, reveal);
  }, []);

  const s: Shared = {
    current,
    counts,
    dirCounts,
    changedDirs,
    open: narrowed ? narrowOpen : open,
    toggle: (p) =>
      narrowed
        ? setNarrowOpen((o) => {
            const n = new Set(o);
            if (n.has(p)) n.delete(p);
            else n.add(p);
            return n;
          })
        : setOpenList(open.has(p) ? openList.filter((x) => x !== p) : [...openList, p]),
  };
  const f = filter.trim();
  // 絞り込みを消したら、ツリーのスクロールの位置を戻す
  const bodyRef = useRef<HTMLDivElement>(null);
  const treeTop = useRef(0);
  const hadFilter = useRef(false);
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    if (f && !hadFilter.current) el.scrollTop = 0;
    else if (!f && hadFilter.current) requestAnimationFrame(() => (el.scrollTop = treeTop.current));
    hadFilter.current = !!f;
  }, [!!f]);

  return (
    <div class="tree">
      <input
        ref={inputRef}
        class="tree-filter"
        value={filter}
        placeholder={`ファイル名・関数や型の名前で探す（${MOD}P）`}
        title={`ファイル名は飛び飛びでも当たる（例: cvw → CodeView.tsx）。空白で区切ると、全部の言葉に当たるものだけ。↑↓ で選び、Enter で開き、Esc で消す（${MOD}P・${MOD}K でここへ）`}
        onInput={(e) => {
          if (!f && bodyRef.current) treeTop.current = bodyRef.current.scrollTop;
          setFilter(e.currentTarget.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setKb((i) => Math.min(i + 1, hitCount - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setKb((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter" && f) {
            openHit(kb);
          } else if (e.key === "Escape") {
            setFilter("");
          }
        }}
      />
      {/* 絞り込み中は、道具の行と読む順を隠す */}
      <div class="tree-tools" hidden={!!f}>
        <FeatureMenu />
        <button class="link" onClick={() => (narrowed ? setNarrowOpen(new Set(allDirs)) : setOpenList(allDirs))} title="すべてのフォルダを開く">
          すべて開く
        </button>
        <button class="link" onClick={() => (narrowed ? setNarrowOpen(new Set()) : setOpenList([]))} title="すべてのフォルダを閉じる">
          すべて閉じる
        </button>
        {ws.changedFiles.size > 0 && (
          <label class="tree-only-changed" title="比べる元から変わったファイルだけを出す">
            <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.currentTarget.checked)} />
            変わったファイルだけ
          </label>
        )}
      </div>
      {!f && <ReadOrder current={current} count={base.length} changedOnly={changedOnly} />}
      <div class="tree-body" ref={bodyRef}>
        {f ? (
          <>
            <p class="tree-sec">ファイル（{found.files.length}）</p>
            {found.files.map((h, i) => {
              const p = h.path;
              const cut = p.lastIndexOf("/") + 1;
              return (
                <button
                  key={p}
                  class={`tree-row ${current === p ? "current" : ""} ${kb === i ? "kb" : ""} ${ws.reads[p] ? "read" : ""}`}
                  style={{ "--depth": 0 }}
                  onMouseEnter={() => setKb(i)}
                  onClick={() => ws.openFile(p)}
                  title={p}
                >
                  <FileIcon path={p} />
                  <span class="name">
                    <Highlighted text={p.slice(cut)} positions={h.positions.filter((x) => x >= cut).map((x) => x - cut)} />
                    {cut > 0 && (
                      <small class="sub">
                        {" "}
                        <Highlighted text={p.slice(0, cut - 1)} positions={h.positions.filter((x) => x < cut - 1)} />
                      </small>
                    )}
                  </span>
                  <FileMarks path={p} n={counts.get(p)} />
                </button>
              );
            })}
            {!found.files.length && <p class="empty">ファイルは見つかりません</p>}
            <p class="tree-sec">
              名前（関数・クラス・型など）{found.busy ? <span class="spinner" title="探しています（初めては、言語サーバーの準備に少しかかります）" /> : `（${found.symbols.length}）`}
            </p>
            {found.symbols.map((h, j) => {
              const i = found.files.length + j;
              return (
                <button
                  key={`${h.path}:${h.line}:${h.name}`}
                  class={`tree-row ${kb === i ? "kb" : ""}`}
                  style={{ "--depth": 0 }}
                  onMouseEnter={() => setKb(i)}
                  onClick={() => openHit(i)}
                  title={`${h.path}:${h.line}${h.container ? `（${h.container} の中）` : ""}`}
                >
                  <FileIcon path={h.path} />
                  <span class="name">
                    <b>{h.name}</b> <span class="badge">{h.kind}</span>
                    <small class="sub">
                      {" "}
                      {h.path.slice(h.path.lastIndexOf("/") + 1)}:{h.line}
                    </small>
                  </span>
                </button>
              );
            })}
            {found.error && <p class="empty error">{found.error}</p>}
            {!found.busy && !found.error && !found.symbols.length && <p class="empty">名前は見つかりません</p>}
            {found.byText && <p class="sub tree-more">一部の言語は、言語サーバーが無いため文字の検索で探しています。</p>}
          </>
        ) : (
          tree.map((n) => <Node key={n.path} node={n} depth={0} s={s} />)
        )}
      </div>
    </div>
  );
}
