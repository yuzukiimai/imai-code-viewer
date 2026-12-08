// 左の「参照」タブの、呼び出し階層。呼び出し元（この関数を呼んでいる所）か、呼び出し先（この関数が呼んでいる所）を木の形で出す。
// 段は ▸ を押したときに読む。同じものが上の段にあれば（くり返しの呼び出し）、それ以上は開かない。
// フォルダの外のもの（標準ライブラリ・node_modules）は、下に畳んでまとめる。
import { useState } from "preact/hooks";
import type { CallDir, CallNode, CallsResult } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { FileIcon } from "../files/FileIcon.tsx";
import { useWorkspace } from "../workspace/context.ts";

type Item = CallsResult["items"][number];

const keyOf = (n: CallNode) => `${n.path}:${n.line}:${n.col}`;
const MAX_DEPTH = 10;

function CallRow({ item, dir, ancestors }: { item: Item; dir: CallDir; ancestors: Set<string> }) {
  const ws = useWorkspace();
  const [open, setOpen] = useState(false);
  const [kids, setKids] = useState<CallsResult | null>(null);
  const [error, setError] = useState("");
  const key = keyOf(item);
  const loop = ancestors.has(key);
  const canOpen = item.inProject && item.kind !== "ファイル" && !loop && ancestors.size < MAX_DEPTH;

  const toggle = () => {
    if (!canOpen) return;
    setOpen(!open);
    if (!kids && !open) {
      api
        .calls(ws.id, item.path, item.line, item.col, dir)
        .then(setKids)
        .catch((e) => setError(e.message));
    }
  };
  const goTo = (path: string, line: number) => item.inProject && ws.openFile(path, { start: line, end: line });
  // 呼び出し元なら、呼んでいる行へ。呼び出し先なら、その関数の定義へ
  const site = item.sites[0];
  const mainTarget = dir === "in" && site ? site : { path: item.path, line: item.line };
  const inner = new Set(ancestors).add(key);

  return (
    <li>
      <div class="call-row">
        <button class={`call-twist ${canOpen ? "" : "none"}`} aria-expanded={canOpen ? open : undefined} onClick={toggle} title={loop ? "上の段と同じもの（くり返しの呼び出し）" : canOpen ? "この下の段を出す" : ""}>
          {canOpen ? (open ? "▾" : "▸") : loop ? "↺" : ""}
        </button>
        <button class="call-name" disabled={!item.inProject} onClick={() => goTo(mainTarget.path, mainTarget.line)} title={`${item.path}:${item.line}`}>
          <FileIcon path={item.path} />
          <span class="call-label">{item.name}</span>
          {item.kind && <small class="sub">{item.kind}</small>}
          <small class="sub call-path">
            {item.path.split("/").at(-1)}:{item.line}
          </small>
        </button>
      </div>
      {item.sites.length > 1 && (
        <div class="call-sites">
          {item.sites.map((s) => (
            <button key={`${s.path}:${s.line}`} class="link" onClick={() => goTo(s.path, s.line)} title={`${s.path} の ${s.line} 行目`}>
              {s.line} 行目
            </button>
          ))}
        </div>
      )}
      {open && (
        <div class="call-kids">
          {error && <p class="error">{error}</p>}
          {!kids && !error && (
            <p class="sub">
              <span class="spinner" /> 読んでいます…
            </p>
          )}
          {kids && (kids.items.length ? <CallList items={kids.items} dir={dir} ancestors={inner} /> : <p class="sub">{kids.error ?? "ありません"}</p>)}
        </div>
      )}
    </li>
  );
}

function CallList({ items, dir, ancestors }: { items: Item[]; dir: CallDir; ancestors: Set<string> }) {
  const row = (it: Item) => <CallRow key={`${keyOf(it)}:${it.sites[0]?.line ?? 0}`} item={it} dir={dir} ancestors={ancestors} />;
  const inside = items.filter((x) => x.inProject);
  const outside = items.filter((x) => !x.inProject);
  return (
    <ul class="call-list">
      {inside.map(row)}
      {outside.length > 0 && (
        <li>
          <details class="call-outside">
            <summary class="sub">フォルダの外（ライブラリなど） {outside.length}</summary>
            <ul class="call-list">{outside.map(row)}</ul>
          </details>
        </li>
      )}
    </ul>
  );
}

export function CallTree({ result, dir }: { result: CallsResult; dir: CallDir }) {
  const ws = useWorkspace();
  const root = result.root;
  if (!root) return <p class="sub">{result.error ?? "関数やメソッドではないため、呼び出し階層を出せません。「参照を検索」を使ってください"}</p>;
  return (
    <div class="call-tree">
      <p class="nav-note">
        ▸ を押すと、さらに{dir === "in" ? "上の呼び出し元" : "先の呼び出し先"}をたどれます。名前を押すと、{dir === "in" ? "呼んでいる場所" : "定義"}へ飛びます。
      </p>
      <button class="call-root" onClick={() => ws.openFile(root.path, { start: root.line, end: root.line })} title={`${root.path}:${root.line}`}>
        <FileIcon path={root.path} />
        <strong>{root.name}</strong> <small class="sub">{root.kind}</small>
      </button>
      {result.error && <p class="nav-note">{result.error}</p>}
      {result.items.length ? (
        <CallList items={result.items} dir={dir} ancestors={new Set([keyOf(root)])} />
      ) : (
        <p class="sub">{dir === "in" ? "呼び出し元が見つかりませんでした（ほかのパッケージや、関数を値として渡している場所からの呼び出しは出ないことがあります）" : "呼び出し先が見つかりませんでした"}</p>
      )}
    </div>
  );
}
