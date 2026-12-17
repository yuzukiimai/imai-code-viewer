// 前提知識。Web・TypeScript・React・DB・道具などの基本の言葉を、分野ごとに上から読める順で並べる。
// - 押すと、くわしい説明・たとえ・このリポジトリのどこに出てくるか・関連する言葉が開く
// - 言葉で探せる。説明の中の言葉は、ほかの項目・用語集へのリンクになる
// - ほかの画面の言葉のリンク（lib/term-links.ts）から来たら、その項目を開いて光らせる
import { useEffect, useRef, useState } from "preact/hooks";
import type { PrimerItem } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { esc as escapeHtml } from "../../lib/html.ts";
import { linkTerms } from "../../lib/term-links.ts";
import { useWorkspace } from "../workspace/context.ts";
import { AskAbout } from "../threads/AskAbout.tsx";

export function PrimerSection({ focus }: { focus: string | null }) {
  const ws = useWorkspace();
  const [q, setQ] = useState("");
  const root = useRef<HTMLElement>(null);
  const all = ws.primer.flatMap((c) => c.items);
  const byId = new Map(all.map((it) => [it.id, it]));
  const query = q.trim().toLowerCase();
  const hit = (it: PrimerItem) => !query || `${it.term} ${it.en} ${it.one} ${it.body}`.toLowerCase().includes(query);
  const open = (id: string) => {
    const d = root.current?.querySelector<HTMLDetailsElement>(`.pitem[data-pid="${CSS.escape(id)}"]`);
    if (!d) return;
    d.open = true;
    d.scrollIntoView({ block: "center", behavior: "smooth" });
    d.animate?.([{ boxShadow: "0 0 0 3px var(--cyan)" }, { boxShadow: "none" }], 1600);
  };
  useEffect(() => {
    if (!focus) return;
    setQ("");
    requestAnimationFrame(() => open(focus));
  }, [focus, ws.primer]);
  if (!ws.primer.length) return <p class="sub">読み込んでいます…</p>;
  return (
    <section class="learn-section primer" ref={root}>
      <p class="sub">
        コードを読むのに要る、Web・TypeScript・React・DB・道具などの基本の言葉。上から順に読むと分かりやすい。押すと、くわしい説明・たとえ・このリポジトリのどこに出てくるかが開く。このプロジェクトだけの言葉は「用語集」にある。
      </p>
      <div class="chips">
        {ws.primer.map((c) => (
          <button class="chip" onClick={() => root.current?.querySelector(`[data-pcat="${CSS.escape(c.id)}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" })}>
            {c.title} <small>{c.items.length}</small>
          </button>
        ))}
      </div>
      <input class="primerq" value={q} placeholder="言葉で探す（例: API、非同期、マイグレーション）" spellcheck={false} onInput={(e) => setQ(e.currentTarget.value)} />
      {ws.primer.map((c) => {
        const items = c.items.filter(hit);
        if (!items.length) return null;
        return (
          <div class="pcat" data-pcat={c.id} key={c.id}>
            <h3>
              {c.title}
              <small>{c.lead}</small>
            </h3>
            {items.map((it) => (
              <Item key={it.id} it={it} byId={byId} onSee={open} />
            ))}
          </div>
        );
      })}
      {!all.some(hit) && <p class="sub">見つかりません。</p>}
    </section>
  );
}

function Item({ it, byId, onSee }: { it: PrimerItem; byId: Map<string, PrimerItem>; onSee: (id: string) => void }) {
  const ws = useWorkspace();
  const body = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState(false);
  // 説明の中の言葉を、ほかの項目・用語集へのリンクにする（この項目自身は除く）。文字は Preact が描かない div にだけ入れる
  useEffect(() => {
    if (!opened || !body.current) return;
    for (const el of body.current.querySelectorAll<HTMLElement>(".pt")) linkTerms(el, ws.termIndex, it.id);
  }, [opened, ws.termIndex, it]);
  const see = (it.see ?? []).map((id) => byId.get(id)).filter((x): x is PrimerItem => !!x);
  return (
    <details class="pitem" data-pid={it.id} onToggle={(e) => setOpened((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>
        <b>{it.term}</b>
        {it.en && <small class="pen">{it.en}</small>}
        <div class="pone">{it.one}</div>
      </summary>
      <div ref={body}>
        {it.body.split(/\n\s*\n/).map((para) => (
          <div class="pbody pt" dangerouslySetInnerHTML={{ __html: escapeHtml(para.trim()) }} />
        ))}
        {it.code && (
          <div class="pcode">
            <b>コードでは</b>
            <pre>{it.code}</pre>
          </div>
        )}
        {it.like && (
          <div class="plike">
            <b>たとえると</b> <span class="pt" dangerouslySetInnerHTML={{ __html: escapeHtml(it.like) }} />
          </div>
        )}
        {!!it.repo?.length && (
          <div class="prepo">
            <b>このリポジトリでは</b>
            <ul>
              {it.repo.map((r) => (
                <li>
                  {r.label}: <RepoLink path={r.path} find={r.find} />
                </li>
              ))}
            </ul>
          </div>
        )}
        {see.length > 0 && (
          <div class="psee">
            <b>関連する言葉</b>{" "}
            {see.map((x, i) => (
              <>
                {i > 0 && "・"}
                <button class="link" onClick={() => onSee(x.id)}>
                  {x.term}
                </button>
              </>
            ))}
          </div>
        )}
        <AskAbout page="home" label={`前提知識「${it.term}」`} text={`${it.term}${it.en ? `（${it.en}）` : ""}: ${it.one} ${it.body}${it.code ? `\n\n${it.code}` : ""}`} />
      </div>
    </details>
  );
}

/** そのファイルの、find を含む最初の行を開く（フォルダなら、ツリーで見せる） */
function RepoLink({ path, find }: { path: string; find?: string }) {
  const ws = useWorkspace();
  const go = async () => {
    if (!ws.fileSet.has(path)) return ws.openFile(path);
    let line = 0;
    if (find) {
      const f = await api.file(ws.id, path).catch(() => null);
      if (f && "text" in f) line = f.text.split("\n").findIndex((l) => l.includes(find)) + 1;
    }
    ws.openFile(path, line > 0 ? { start: line, end: line } : null);
  };
  return (
    <button class="link mono" title={find ? `「${find}」の行を開く` : path} onClick={go}>
      {ws.layout.shortPath(path)}
    </button>
  );
}
