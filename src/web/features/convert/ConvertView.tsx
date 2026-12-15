// コードの変換（TypeScript → JavaScript・やさしい書き方）の結果のタブ（map=conv:js:<path>）。
// 結果が無ければ開いたときに作り始める。ルールの md はこの画面からも直せる（保存データの場所の rules/ にあり、エディタで直してもよい）。
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { CONVERT_LABEL, convertedName } from "../../../shared/convert.ts";
import type { ConvertKind, ConvertRules, ConvertState } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { highlight } from "../../lib/highlight.ts";
import { markdownToHtml } from "../../lib/markdown/render.ts";
import { FileIcon } from "../files/FileIcon.tsx";
import { ModelSelect, useJobModel } from "../learn/ModelSelect.tsx";
import { useRichContent } from "../markdown/useRichContent.ts";
import { useWorkspace } from "../workspace/context.ts";

export function ConvertView({ kind, path }: { kind: ConvertKind; path: string }) {
  const ws = useWorkspace();
  const [model, setModel] = useJobModel();
  const [st, setSt] = useState<ConvertState | null>(null);
  const [err, setErr] = useState("");
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const started = useRef(false);
  const tick = ws.convertTicks[path] ?? 0;
  const name = convertedName(path, kind);

  useEffect(() => {
    let alive = true;
    api
      .convert(ws.id, kind, path)
      .then((s) => {
        if (!alive) return;
        setSt(s);
        setErr("");
        // まだ作っていなければ、開いたときに作り始める（このタブを開いた = 作ってほしい）
        if (!s.result && !started.current) {
          started.current = true;
          start();
        }
      })
      .catch((e) => alive && setErr(e.message));
    return () => {
      alive = false;
    };
  }, [ws.id, kind, path, tick, ws.filesVersion]);

  const start = () => {
    started.current = true;
    api.startConvert(ws.id, kind, path, model).catch((e) => setErr(e.message));
  };

  const r = st?.result;
  const lines = useMemo(() => (r?.code ? highlight(r.code, name) : []), [r?.code, name]);
  const notesRef = useRef<HTMLDivElement>(null);
  const onNotesClick = useRichContent(notesRef, [r?.notes], { terms: true });
  const notesHtml = useMemo(
    () => (r?.notes ? markdownToHtml(r.notes, { dir: "", isFile: (p) => ws.fileSet.has(p), isDir: (p) => ws.dirSet.has(p) }) : ""),
    [r?.notes, ws.fileSet, ws.dirSet],
  );
  const copy = () => {
    if (!r?.code) return;
    navigator.clipboard.writeText(r.code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const pending = r?.status === "pending";
  return (
    <div class="code convert-view" data-path={path}>
      <div class="code-head">
        <FileIcon path={name} />
        <code class="code-path">{name.slice(name.lastIndexOf("/") + 1)}</code>
        <span class="sub">
          <a href="#" title="元のファイルを開く" onClick={(e) => (e.preventDefault(), ws.openFile(path))}>
            {path}
          </a>{" "}
          を{CONVERT_LABEL[kind]}にしたもの
        </span>
        <span class="spacer" />
        <ModelSelect value={model} onChange={setModel} />
        <button disabled={pending} onClick={start} title="今のルールで、もう一度 Claude に書き直してもらう">
          {pending ? "書き直し中…" : r ? "作り直す" : "作る"}
        </button>
        <button class="toggle" aria-pressed={editing} onClick={() => setEditing(!editing)} title="変換のルール（md）を見る・直す">
          ルールを編集
        </button>
        <button disabled={!r?.code} onClick={copy} title="書き直したコードをコピーする">
          {copied ? "コピーした" : "コピー"}
        </button>
      </div>

      {editing && <RulesEditor kind={kind} onClose={() => setEditing(false)} />}

      {err && <p class="convert-msg error">{err}</p>}
      {pending && <p class="convert-msg">Claude が書き直しています（長いファイルは数分かかります）。{r?.code ? "前の結果を出しています。" : ""}</p>}
      {r?.status === "error" && <p class="convert-msg error">作れませんでした: {r.error}</p>}
      {r?.status === "done" && (st?.sourceChanged || st?.rulesChanged) && (
        <p class="convert-msg warn">
          {st.sourceChanged ? "作ったあとに元のファイルが変わりました。" : ""}
          {st.rulesChanged ? "作ったあとにルールが変わりました。" : ""}
          <button class="link" onClick={start}>
            作り直す
          </button>
        </p>
      )}
      {r?.status === "done" && <p class="convert-msg sub">{new Date(r.createdAt).toLocaleString()} に作成（{r.model}）。Claude が書き直したものなので、動きが元と同じとは限りません。</p>}

      {notesHtml && (
        <details class="convert-notes" open>
          <summary>変えたところ</summary>
          <div class="md" ref={notesRef} onClick={onNotesClick} dangerouslySetInnerHTML={{ __html: notesHtml }} />
        </details>
      )}

      {lines.length > 0 && (
        <div class="code-body">
          {lines.map((html, i) => (
            <div class="line" key={i}>
              <span />
              <span class="ln">{i + 1}</span>
              <code dangerouslySetInnerHTML={{ __html: html || " " }} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** ルールの md を直す。保存すると、次の変換から効く */
function RulesEditor({ kind, onClose }: { kind: ConvertKind; onClose: () => void }) {
  const [rules, setRules] = useState<ConvertRules | null>(null);
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");
  const load = (r: ConvertRules) => (setRules(r), setText(r.text));
  useEffect(() => {
    api.convertRules(kind).then(load).catch((e) => setMsg(e.message));
  }, [kind]);
  const save = () =>
    api
      .saveConvertRules(kind, text)
      .then((r) => (load(r), setMsg("保存しました。次の変換から効きます")))
      .catch((e) => setMsg(e.message));
  const reset = () => {
    if (!confirm("ルールを、はじめの中身に戻しますか？（今の中身は消えます）")) return;
    api
      .resetConvertRules(kind)
      .then((r) => (load(r), setMsg("はじめの中身に戻しました")))
      .catch((e) => setMsg(e.message));
  };
  const dirty = rules !== null && text !== rules.text;
  return (
    <div class="convert-rules">
      <p class="sub">
        「{CONVERT_LABEL[kind]}」のルール。ファイルは <code>{rules?.file ?? "…"}</code> にあり、エディタで直しても同じです（変換のたびに読み直します）。
      </p>
      <textarea value={text} onInput={(e) => setText(e.currentTarget.value)} spellcheck={false} rows={18} />
      <div class="convert-rules-bar">
        <button disabled={!dirty} onClick={save}>
          保存
        </button>
        <button disabled={!rules || rules.isDefault} onClick={reset}>
          はじめの中身に戻す
        </button>
        <button onClick={onClose}>閉じる</button>
        <span class="sub">{dirty ? "保存していない変更があります" : msg}</span>
      </div>
    </div>
  );
}
