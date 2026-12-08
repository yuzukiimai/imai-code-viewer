// 変わった JS・TS のファイルの上に出す「何が変わったか」の帯。関数・クラス・型・定数などの名前の単位で一言にする。
// AI は使わない（shared/syntax/symbol-changes.ts）。変わる前の中身はサーバーから読む。項目を押すと、その行へ移る。
import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "../../api/client.ts";
import { isJsLike } from "../../../shared/syntax/declarations.ts";
import { symbolChanges } from "../../../shared/syntax/symbol-changes.ts";
import { useWorkspace } from "../workspace/context.ts";

const SHOW = 14;
const MARK = { add: "+", mod: "~", del: "−" } as const;

export function SymbolChangesBar({ path, text }: { path: string; text: string }) {
  const ws = useWorkspace();
  const changed = ws.changedFiles.get(path);
  const want = !!changed && isJsLike(path) && (changed.status === "added" || changed.status === "modified" || changed.status === "renamed");
  /** 変わる前の中身。足したファイルは null、まだ読んでいなければ undefined */
  const [before, setBefore] = useState<string | null | undefined>(undefined);
  const [open, setOpen] = useState(true);
  const [all, setAll] = useState(false);

  useEffect(() => {
    setBefore(undefined);
    if (!want) return;
    if (changed!.status === "added") return setBefore(null);
    let alive = true;
    api
      .oldText(ws.id, path)
      .then((r) => alive && setBefore(r.text))
      .catch(() => alive && setBefore(undefined));
    return () => {
      alive = false;
    };
  }, [ws.id, path, want, ws.changes?.baseSha]);

  const items = useMemo(() => (want && before !== undefined ? symbolChanges(path, before, text) : []), [want, before, path, text]);
  if (!items.length) return null;

  const lineAt = (at: number) => {
    let n = 1;
    for (let i = 0; i < at && i < text.length; i++) if (text[i] === "\n") n++;
    return n;
  };
  const shown = all ? items : items.slice(0, SHOW);

  return (
    <div class="sym-bar">
      <button class="link sym-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "▾" : "▸"} 何が変わったか <small>{items.length}</small>
      </button>
      {open && (
        <ul class="sym-list">
          {shown.map((c, i) => (
            <li key={i} class={`sym-${c.change}`}>
              <span class="sym-mark">{MARK[c.change]}</span>
              {c.at != null ? (
                <button
                  class="link"
                  onClick={() => {
                    const n = lineAt(c.at!);
                    ws.openFile(path, { start: n, end: n });
                  }}
                >
                  {c.text}
                </button>
              ) : (
                <span>{c.text}</span>
              )}
            </li>
          ))}
          {items.length > SHOW && !all && (
            <li>
              <button class="link" onClick={() => setAll(true)}>
                ほか {items.length - SHOW} 件を出す
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
