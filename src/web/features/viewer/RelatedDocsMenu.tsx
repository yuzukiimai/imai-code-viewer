// ファイルの見出しの「関係する文書」。このファイルのパス・フォルダ・名前が書いてある .md を並べる（どれに当たったかも出す）。
// 文書（.md）を開いているときは「出てくるコード」として、その文書に書いてあるファイル・フォルダも出す。フォルダは押すと中のファイルを出す。
import { OPEN_BESIDE_EVENT } from "../workspace/panes.ts";
import { useEffect, useRef, useState } from "preact/hooks";
import type { RelatedDocs } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { FileIcon } from "../files/FileIcon.tsx";
import { useWorkspace } from "../workspace/context.ts";

const MAX_IN_DIR = 40;

export function RelatedDocsMenu({ path }: { path: string }) {
  const ws = useWorkspace();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<RelatedDocs | null>(null);
  const [error, setError] = useState("");
  const [dirOpen, setDirOpen] = useState<string | null>(null);
  /** 14 件より多いときの絞り込み */
  const [q, setQ] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);
  const isDoc = /\.(?:md|mdx|markdown)$/i.test(path);

  // ファイルが変わったら、読み直す
  useEffect(() => {
    setData(null);
    setOpen(false);
    setDirOpen(null);
  }, [path, ws.filesVersion]);

  useEffect(() => {
    if (!open) return;
    if (!data) {
      setError("");
      api
        .related(ws.id, path)
        .then(setData)
        .catch((e) => setError(e.message));
    }
    const onDown = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("mousedown", onDown);
    addEventListener("keydown", onKey);
    return () => {
      removeEventListener("mousedown", onDown);
      removeEventListener("keydown", onKey);
    };
  }, [open, path, ws.id]);

  // 右のペインで開く（無ければ分けて作る。読んでいるコードを残したまま見比べられるように）
  const go = (p: string) => {
    setOpen(false);
    dispatchEvent(new CustomEvent(OPEN_BESIDE_EVENT, { detail: p }));
  };
  const empty = data && !data.docs.length && !data.code.length;
  const many = !!data && data.docs.length + data.code.length > 14;
  const qs = q.trim().toLowerCase();
  const hit = (p: string) => !qs || p.toLowerCase().includes(qs);

  return (
    <div class="related-menu" ref={boxRef}>
      <button class="link" aria-expanded={open} onClick={() => setOpen(!open)} title={isDoc ? "この文書に出てくるコードと、関係する文書" : "このファイルのパス・フォルダ・名前が書いてある文書"}>
        {isDoc ? "出てくるコード" : "関係する文書"}
      </button>
      {open && (
        <div class="related-pop">
          {!data && !error && <p class="sub">探しています…</p>}
          {error && <p class="error">{error}</p>}
          {many && <input class="outline-filter" placeholder="絞り込み" spellcheck={false} autoFocus value={q} onInput={(e) => setQ(e.currentTarget.value)} />}
          {empty && <p class="sub">{isDoc ? "この文書に出てくるコードも、関係する文書も見つかりませんでした" : "関係する文書は見つかりませんでした"}</p>}
          {!!data?.code.length && (
            <>
              <h3>この文書に出てくるコード</h3>
              <ul class="related-list">
                {data.code.filter((c) => hit(c.path)).map((c) => (
                  <li key={c.path}>
                    <button class="related-item" onClick={() => (c.dir ? setDirOpen(dirOpen === c.path ? null : c.path) : go(c.path))} aria-expanded={c.dir ? dirOpen === c.path : undefined}>
                      <FileIcon path={c.path} kind={c.dir ? "folder" : "file"} open={dirOpen === c.path} />
                      <code>{c.path}</code>
                    </button>
                    {c.dir && dirOpen === c.path && (
                      <ul class="related-list nested">
                        {ws.files
                          .filter((f) => f.startsWith(`${c.path}/`))
                          .slice(0, MAX_IN_DIR)
                          .map((f) => (
                            <li key={f}>
                              <button class="related-item" onClick={() => go(f)}>
                                <FileIcon path={f} kind="file" />
                                <code>{f.slice(c.path.length + 1)}</code>
                              </button>
                            </li>
                          ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
          {!!data?.docs.length && (
            <>
              <h3>関係する文書</h3>
              <ul class="related-list">
                {data.docs.filter((d) => hit(d.path)).map((d) => (
                  <li key={d.path}>
                    <button class="related-item doc" onClick={() => go(d.path)} title={d.path}>
                      <span class="related-title">{d.title}</span>
                      <small class="sub">
                        {d.path} ・ {d.reasons.join(" / ")}
                      </small>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
