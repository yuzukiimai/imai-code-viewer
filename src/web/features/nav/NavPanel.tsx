// 左の「参照」タブ。参照の一覧、いくつもある定義の候補、開けないファイル（ライブラリなど）の定義を並べる。
// 呼び出し階層（CallTree.tsx）もここに出す。上の「呼び出し元／呼び出し先」で向きを替える。
import { useState } from "preact/hooks";
import { useWorkspace } from "../workspace/context.ts";
import { CallTree } from "./CallTree.tsx";
import type { NavLocation } from "../../../shared/types.ts";
import { FileIcon } from "../files/FileIcon.tsx";
import { kindLabel } from "./useNav.ts";
import { escRe, refTags } from "./ref-tags.ts";

function groupByPath(locs: NavLocation[]) {
  const m = new Map<string, NavLocation[]>();
  for (const l of locs) m.set(l.path, [...(m.get(l.path) ?? []), l]);
  return [...m.entries()];
}

function Marked({ text, word }: { text: string; word: string }) {
  if (!word) return <>{text}</>;
  const parts = text.split(new RegExp(`(\\b${escRe(word)}\\b)`));
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}</>;
}

function RefTagsView({ tags }: { tags: { def: boolean; imp: boolean; write: boolean } }) {
  return (
    <>
      {tags.def && <em class="tg d">定義</em>}
      {tags.imp && <em class="tg i">import</em>}
      {tags.write && <em class="tg w">代入</em>}
    </>
  );
}

export function NavPanel() {
  const ws = useWorkspace();
  /** 押した行（光ったまま残す） */
  const [picked, setPicked] = useState("");
  const p = ws.nav.panel;
  if (!p) return <p class="pane-empty sub">名前を ⌘（Ctrl）+ クリックすると定義へ、⌘ + Shift + クリックすると参照を探します。</p>;
  if (p.kind === "calls") {
    const { dir, at } = p;
    return (
      <div class="nav-panel">
        <div class="nav-head">
          <div class="segmented inline">
            <button aria-pressed={dir === "in"} onClick={() => ws.nav.calls("in", at.path, at.line, at.col)} title="この関数を呼んでいる所">
              呼び出し元
            </button>
            <button aria-pressed={dir === "out"} onClick={() => ws.nav.calls("out", at.path, at.line, at.col)} title="この関数が呼んでいる所">
              呼び出し先
            </button>
          </div>
          <span class="spacer" />
          <button class="link" title="一覧を消す" onClick={ws.nav.clear}>
            ✕
          </button>
        </div>
        {p.loading && (
          <p class="sub">
            <span class="spinner" /> 言語サーバーに聞いています…
          </p>
        )}
        {p.error && <p class="error">{p.error}</p>}
        {p.result && <CallTree result={p.result} dir={dir} />}
      </div>
    );
  }
  if (p.loading) return <p class="pane-empty sub"><span class="spinner" /> {kindLabel(p.kind)}を探しています…</p>;
  if (p.error) return <p class="pane-empty error">{p.error}</p>;
  const r = p.result!;
  const tagged = r.locations.map((l) => ({ l, tags: refTags(l.text ?? "", r.word) }));
  const uses = tagged.filter((x) => !x.tags.def && !x.tags.imp).length;
  // 定義のあるファイルを上に
  const groups = groupByPath(r.locations).sort(([a, la], [b, lb]) => {
    const d = (x: NavLocation[]) => (x.some((l) => refTags(l.text ?? "", r.word).def) ? 1 : 0);
    return d(lb) - d(la) || a.localeCompare(b);
  });
  return (
    <div class="nav-panel">
      <div class="nav-head">
        <strong>
          「{r.word}」の{kindLabel(p.kind)}
        </strong>{" "}
        <small class="sub">
          {r.locations.length}件{p.kind === "references" && uses ? `（使用 ${uses}）` : ""}
        </small>
        <span class="spacer" />
        <button class="link" title="一覧を消す" onClick={ws.nav.clear}>
          ✕
        </button>
      </div>
      {r.by === "text" && <p class="nav-note">言語サーバーが無いため、文字の検索で探しました。同じ名前の別のものも出ることがあります。</p>}
      {r.error && <p class="nav-note">{r.error}</p>}
      {!r.locations.length && <p class="sub">見つかりませんでした。</p>}
      {groups.map(([path, locs]) => (
        <div class="nav-file" key={path}>
          <div class="nav-file-head" title={path}>
            <FileIcon path={path} /> {path.split("/").pop()} <small class="sub">{path.includes("/") ? path.replace(/\/[^/]*$/, "") : ""}</small>
            <small class="nav-n">{locs.length}</small>
          </div>
          {locs.map((l) =>
            l.inProject ? (
              <button
                key={`${l.line}:${l.col}`}
                class={`nav-hit ${picked === `${l.path}:${l.line}:${l.col}` ? "on" : ""}`}
                onClick={() => (setPicked(`${l.path}:${l.line}:${l.col}`), ws.openFile(l.path, { start: l.line, end: l.endLine }))}
              >
                <span class="ln">{l.line}</span>
                <RefTagsView tags={refTags(l.text ?? "", r.word)} />
                <code>
                  <Marked text={(l.text ?? "").trim()} word={r.word} />
                </code>
              </button>
            ) : (
              <div key={`${l.line}:${l.col}`} class="nav-ext">
                <small class="sub">{l.line} 行目（このフォルダの外か、開けないファイル）</small>
                {l.snippet && <pre>{l.snippet}</pre>}
              </div>
            ),
          )}
        </div>
      ))}
    </div>
  );
}
