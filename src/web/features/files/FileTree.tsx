// 左のファイルツリー。上の欄に文字を入れると、パスにその文字を含むファイルだけにする。
// - 開いているファイルのフォルダは、自動で開く。開け閉めしたフォルダは覚える（プロジェクトごと）
// - 「すべて開く」「すべて閉じる」。差分があれば「変わったファイルだけ」で、変わったファイルだけの木にする
// - フォルダの中身は、開いているときだけ作る（大きなリポジトリでも重くしないため）
// - 読んだファイルは薄く出し ✓ を付ける。フォルダには「読んだ数/ファイル数」
// - 日本語訳: 訳のあるファイルに「訳」（作っている途中は「訳…」、古いものは「訳 古」）、フォルダには訳のある数
// - 「外したファイルも」で、.gitignore で外したファイルも薄い斜めの字で出す（絞っている間は出さない）
// - 「機能で絞る」で、その機能のファイルだけの木にし、上に読む順を出す（feature-scope/）
// - 比べる元から変わったファイルには A・M・R の印、その中のファイルが変わったフォルダには点を出す
import { PIN_EVENT } from "../workspace/panes.ts";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { REVEAL_DIR_EVENT } from "../../lib/handoff.ts";
import { MOD } from "../../lib/platform.ts";
import { useStored } from "../../lib/stored.ts";
import { api } from "../../api/client.ts";
import { useWorkspace } from "../workspace/context.ts";
import { useShowIgnored } from "../viewer/preferences.ts";
import { FileIcon } from "./FileIcon.tsx";
import { FeatureMenu, ReadOrder } from "../feature-scope/FeatureMenu.tsx";
import { buildTree, type TreeNode } from "./tree.ts";
import { TREE_SEARCH_EVENT, useTreeSearch } from "./tree-search.ts";

/** 当たった文字を太字にする */
function Highlighted({ text, positions }: { text: string; positions: number[] }) {
  const set = new Set(positions);
  return <>{[...text].map((ch, i) => (set.has(i) ? <b key={i}>{ch}</b> : ch))}</>;
}

type Shared = {
  current: string | null;
  /** 中のファイルが変わったフォルダ */
  changedDirs: Set<string>;
  /** .gitignore で外したファイルだけが入っているフォルダ */
  ignoredDirs: Set<string>;
  open: Set<string>;
  toggle: (path: string) => void;
};

const CHANGE_MARK = { added: "A", modified: "M", deleted: "D", renamed: "R" } as const;
const JA_MARK = { done: ["訳", "日本語訳あり"], stale: ["訳 古", "ファイルが変わったので、訳が古い"], pending: ["訳…", "日本語訳を作っています"], error: ["訳 ⚠", "日本語訳を作れませんでした"] } as const;

const dirsOf = (path: string) => {
  const parts = path.split("/");
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
};

// フォルダの行には、中の数（質問・読んだ・訳）は出さない（利用者が決めた）。出すのは中が変わった印だけ

/** ファイルのアイコンの直前の「読んだ」のチェックボックス（フォルダの › の位置）。チェックするとファイル名に取り消し線（コードの見出しの「読んだ」と同じ記録） */
function ReadCheck({ path }: { path: string }) {
  const ws = useWorkspace();
  const on = !!ws.reads[path];
  return (
    <input
      type="checkbox"
      class="read-check"
      checked={on}
      title={on ? "読んだ印を外す" : "読んだ印を付ける（ファイル名に取り消し線）"}
      onChange={(e) => api.setRead(ws.id, path, e.currentTarget.checked).catch((err) => ws.nav.say(`読んだ印を変えられませんでした: ${err.message}`))}
    />
  );
}

/** ファイルの行の右の印（層・訳・変わった）。読んだかどうかはチェックボックス、質問・メモの数は出さない（利用者が決めた） */
function FileMarks({ path }: { path: string }) {
  const ws = useWorkspace();
  const ch = ws.changedFiles.get(path);
  const ja = ws.jaStates[path];
  // レイヤードアーキテクチャの層（フォルダだけでなく、ファイルにも出す。利用者の希望）
  const layer = ws.layout.layerOf(path);
  return (
    <>
      {layer?.arch && (
        <span class={`flayertag tree-arch ${layer.color}`} title={`${layer.name}: ${layer.desc}`}>
          {layer.arch.replace(/ 層/, "")}
        </span>
      )}
      {ja && (
        <span class={`ja-mark ${ja}`} title={JA_MARK[ja][1]}>
          {JA_MARK[ja][0]}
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
    <div class={`tree-file ${s.current === node.path ? "current" : ""}`} style={{ "--depth": depth }}>
      <ReadCheck path={node.path} />
      <button
        class={`tree-row ${s.current === node.path ? "current" : ""} ${ws.reads[node.path] ? "read" : ""} ${ws.ignored.set.has(node.path) ? "ignored" : ""}`}
        onClick={() => (s.current === node.path ? dispatchEvent(new CustomEvent(PIN_EVENT, { detail: node.path })) : ws.openFile(node.path))}
        onDblClick={() => dispatchEvent(new CustomEvent(PIN_EVENT, { detail: node.path }))}
        title={[node.path, ws.ignored.set.has(node.path) && ".gitignore で外したファイル", ws.layout.fileRule(node.path)].filter(Boolean).join("\n")}
      >
        <FileIcon path={node.path} />
        <span class="name">{node.name}</span>
        <FileMarks path={node.path} />
      </button>
    </div>
  );
}

function FolderRow({ node, depth, s }: { node: TreeNode; depth: number; s: Shared }) {
  const ws = useWorkspace();
  const open = s.open.has(node.path);
  // フォルダの役目（置き場所）。中のファイルのパスで決める
  const layer = ws.layout.layerOf(`${node.path}/_`);
  // 層が始まるフォルダ（親とは層が違う）にだけ、層の札を出す（レイヤードアーキテクチャの層だけ）
  const parent = node.path.includes("/") ? node.path.slice(0, node.path.lastIndexOf("/")) : "";
  const starts = !!layer?.arch && (!parent || ws.layout.layerOf(`${parent}/_`)?.name !== layer.name);
  return (
    <div>
      <button class={`tree-row folder ${s.ignoredDirs.has(node.path) ? "ignored" : ""}`} data-dir={node.path} style={{ "--depth": depth }} aria-expanded={open} onClick={() => s.toggle(node.path)} title={layer ? `${node.path}/\n${layer.name}: ${layer.desc}` : node.path}>
        <span class="chev">›</span>
        <FileIcon path={node.path} kind="folder" open={open} />
        <span class="name">{node.name}</span>
        {starts && <span class={`flayertag tree-arch ${layer!.color}`}>{layer!.arch!.replace(/ 層/, "")}</span>}
        {s.changedDirs.has(node.path) && <span class="chg-dot" title="中のファイルが変わった" />}
      </button>
      {open && node.children!.map((ch) => <Node key={ch.path} node={ch} depth={depth + 1} s={s} />)}
    </div>
  );
}

function Node({ node, depth, s }: { node: TreeNode; depth: number; s: Shared }) {
  return node.children ? <FolderRow node={node} depth={depth} s={s} /> : <FileRow node={node} depth={depth} s={s} />;
}

const NONE: string[] = [];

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
  const [showIgnored, setShowIgnored] = useShowIgnored();
  const ignoredFiles = narrowed ? NONE : ws.ignored.files;
  const tree = useMemo(
    () => buildTree(ignoredFiles.length ? [...base, ...ignoredFiles] : base, ws.feature?.order.map((o) => o.path)),
    [base, ignoredFiles, ws.feature],
  );
  const changedDirs = useMemo(() => new Set([...ws.changedFiles.keys()].flatMap(dirsOf)), [ws.changedFiles]);
  const allDirs = useMemo(() => [...new Set(base.flatMap(dirsOf))], [base]);
  const ignoredDirs = useMemo(() => {
    const own = new Set(allDirs);
    return new Set(ignoredFiles.flatMap(dirsOf).filter((d) => !own.has(d)));
  }, [ignoredFiles, allDirs]);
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
    changedDirs,
    ignoredDirs,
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
        <button class="link" onClick={() => (narrowed ? setNarrowOpen(new Set(allDirs)) : setOpenList([...new Set([...openList, ...allDirs])]))} title="すべてのフォルダを開く（.gitignore で外したフォルダは除く）">
          すべて開く
        </button>
        <button class="link" onClick={() => (narrowed ? setNarrowOpen(new Set()) : setOpenList([]))} title="すべてのフォルダを閉じる">
          すべて閉じる
        </button>
        {Object.keys(ws.reads).length > 0 && (
          <button
            class="link"
            title="読んだ印（チェック）を全部外す"
            onClick={() => api.clearReads(ws.id).catch((e) => ws.nav.say(e.message))}
          >
            チェックを全部外す
          </button>
        )}
        {ws.changedFiles.size > 0 && (
          <label class="tree-only-changed" title="比べる元から変わったファイルだけを出す">
            <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.currentTarget.checked)} />
            変わったファイルだけ
          </label>
        )}
        {ws.project?.isGit && (
          <label
            class="tree-only-changed"
            title={".gitignore で外したファイル（dist など）も、薄い斜めの字で出す\n秘匿情報らしいファイルと、node_modules などは出さない。機能・変わったファイルで絞っている間は出さない"}
          >
            <input type="checkbox" checked={showIgnored} onChange={(e) => setShowIgnored(e.currentTarget.checked)} />
            外したファイルも
            {ws.ignored.busy && !ws.ignored.files.length && <span class="spinner" />}
          </label>
        )}
        {ws.ignored.capped && <small class="sub">外したファイルが多いので、{ws.ignored.files.length.toLocaleString()} 個まで出しています</small>}
        {ws.ignored.error && <small class="error">外したファイルを読めませんでした: {ws.ignored.error}</small>}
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
                <div key={p} class={`tree-file ${current === p ? "current" : ""}`} style={{ "--depth": 0 }}>
                  <ReadCheck path={p} />
                  <button
                    class={`tree-row ${current === p ? "current" : ""} ${kb === i ? "kb" : ""} ${ws.reads[p] ? "read" : ""} ${ws.ignored.set.has(p) ? "ignored" : ""}`}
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
                    <FileMarks path={p} />
                  </button>
                </div>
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
