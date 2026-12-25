// コードの変換（TypeScript → JavaScript・やさしい書き方）の結果のタブ（map=conv:js:<path>）。
// JavaScript にするのは AI を使わず、サーバーが開くたびに作る（ファイルが変わると作り直す）。
// やさしい書き方は Claude に頼む。結果が無ければ開いたときに作り始める。ルールの md はこの画面からも直せる（アプリのフォルダの rules/ にあり、エディタで直してもよい）。
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { CONVERT_LABEL, convertedName } from "../../../shared/convert.ts";
import type { ConvertKind, ConvertRules, ConvertState } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { around, headingAbove } from "../../lib/fold.ts";
import { highlight } from "../../lib/highlight.ts";
import { lineDiff, pairChanged } from "../../lib/line-diff.ts";
import { markInHtml } from "../../lib/mark.ts";
import { pickSide } from "../../lib/pick-side.ts";
import { useStored } from "../../lib/stored.ts";
import { wordDiff, type CharRange } from "../../lib/word-diff.ts";
import { markdownToHtml } from "../../lib/markdown/render.ts";
import { FileIcon } from "../files/FileIcon.tsx";
import { toPairs } from "../git/diff-rows.ts";
import { ModelSelect, useJobModel } from "../learn/ModelSelect.tsx";
import { useRichContent } from "../markdown/useRichContent.ts";
import { FoldBar, FoldToggle, useFold } from "../viewer/Fold.tsx";
import { useDiffFold, useDiffSplit } from "../viewer/preferences.ts";
import { useWorkspace } from "../workspace/context.ts";

const flag = (key: string) =>
  useStored(
    key,
    (raw) => raw !== "0",
    (v) => (v ? "1" : "0"),
  );
/** 元のコードとの差分を、git の差分の形で出すか（はじめは出す。すべての変換のタブで同じ） */
const useConvertDiff = () => flag("icv.convert.diff");
/** 「変えたところ」を出すか（はじめは出す。すべての変換のタブで同じ） */
const useConvertNotes = () => flag("icv.convert.notes");

/** 行の中の変わった所に印を付ける */
const markWords = (html: string, rs: CharRange[] | undefined, cls: string) =>
  rs?.length ? markInHtml(html, rs.map((r) => ({ ...r, tag: { name: "span", attrs: `class="${cls}"` } }))) : html;

type Row = { kind: "same" | "del" | "add"; a?: number; b?: number; html: string };

export function ConvertView({ kind, path }: { kind: ConvertKind; path: string }) {
  const ws = useWorkspace();
  const [model, setModel] = useJobModel();
  const [st, setSt] = useState<ConvertState | null>(null);
  const [err, setErr] = useState("");
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const started = useRef(false);
  const [diffOn, setDiffOn] = useConvertDiff();
  const [split, setSplit] = useDiffSplit();
  const [fold, setFold] = useDiffFold(false);
  const [notesOn, setNotesOn] = useConvertNotes();
  /** 元のコード（差分を出すため） */
  const [src, setSrc] = useState<string | null>(null);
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
        if (kind !== "js" && !s.result && !started.current) {
          started.current = true;
          start();
        }
      })
      .catch((e) => alive && setErr(e.message));
    return () => {
      alive = false;
    };
  }, [ws.id, kind, path, tick, ws.filesVersion]);

  useEffect(() => {
    if (!diffOn) return;
    let alive = true;
    api
      .file(ws.id, path)
      .then((f) => alive && setSrc(f.text.replaceAll("\r\n", "\n"))) // 改行の種類の違いは、差分にしない
      .catch(() => alive && setSrc(null));
    return () => {
      alive = false;
    };
  }, [ws.id, path, diffOn, ws.filesVersion]);

  const start = () => {
    started.current = true;
    api.startConvert(ws.id, kind, path, model).catch((e) => setErr(e.message));
  };

  const r = st?.result;
  const lines = useMemo(() => (r?.code ? highlight(r.code, name) : []), [r?.code, name]);
  // git の差分の形: 同じ行・消した行（元のコード）・足した行（変換したあと）。組になった行は、行の中で変わった所も濃くする
  const rows = useMemo((): Row[] | null => {
    if (!diffOn || src === null || !r?.code) return null;
    const a = src.split("\n");
    const b = r.code.split(/\r?\n/);
    const aHtml = highlight(src, path);
    const d = lineDiff(a, b);
    const pairs = pairChanged(d);
    const addWords = new Map<number, CharRange[]>();
    const delWords = new Map<number, CharRange[]>();
    for (const [ai, bi] of pairs) {
      const wd = wordDiff(a[ai]!, b[bi]!);
      if (wd) delWords.set(ai, wd.del), addWords.set(bi, wd.add);
    }
    return d.map((x) =>
      x.kind === "same"
        ? { kind: "same", a: x.a, b: x.b, html: lines[x.b] ?? "" }
        : x.kind === "del"
          ? { kind: "del", a: x.a, html: markWords(aHtml[x.a] ?? "", delWords.get(x.a), "wd-del") }
          : { kind: "add", b: x.b, html: markWords(lines[x.b] ?? "", addWords.get(x.b), "wd-add") },
    );
  }, [diffOn, src, r?.code, lines, path]);
  const pairs = useMemo(() => (rows && split ? toPairs(rows) : null), [rows, split]);
  // 変わっていない所をたたむ（画面に出す行で数える）
  const shown: (readonly [Row | null, Row | null])[] = pairs ?? rows?.map((x) => [x, x]) ?? [];
  const folding = useFold(fold && !!rows, shown.length, fold ? shown.flatMap(([a, b], i) => ((a ?? b)!.kind === "same" ? [] : [around(i + 1)])) : [], [], String(split));
  const codeLines = useMemo(() => r?.code?.split("\n") ?? [], [r?.code]);
  const foldBar = (n: number) => {
    const span = folding.at(n);
    return span && <FoldBar key={`fold-${n}`} span={span} total={shown.length} heading={headingAbove((k) => codeLines[shown[k - 1]?.[1]?.b ?? -1], span.end)} onOpen={folding.open} />;
  };
  const count = rows ? { add: rows.filter((x) => x.kind === "add").length, del: rows.filter((x) => x.kind === "del").length } : null;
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
  /** Claude に頼む変換か（JavaScript にするのは AI を使わない） */
  const ai = kind !== "js";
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
        {ai && (
          <>
            <ModelSelect value={model} onChange={setModel} />
            <button disabled={pending} onClick={start} title="今のルールで、もう一度 Claude に書き直してもらう">
              {pending ? "書き直し中…" : r ? "作り直す" : "作る"}
            </button>
            <button class="toggle" aria-pressed={editing} onClick={() => setEditing(!editing)} title="変換のルール（md）を見る・直す">
              ルールを編集
            </button>
          </>
        )}
        <button class="toggle" aria-pressed={diffOn} onClick={() => setDiffOn(!diffOn)} title="元のコードとの違いを、git の差分と同じ形で出す（消した行は赤、足した行は緑）。すべての変換のタブで同じ">
          差分{count && <> <span class="plus">+{count.add}</span> <span class="minus">−{count.del}</span></>}
        </button>
        {diffOn && (
          <button class="toggle" aria-pressed={split} onClick={() => setSplit(!split)} title="左に元のコード、右に変換したあとを並べる。ほかの差分の画面と同じ設定">
            分割
          </button>
        )}
        {diffOn && <FoldToggle on={fold} onChange={setFold} />}
        <button class="toggle" aria-pressed={notesOn} onClick={() => setNotesOn(!notesOn)} title="「変えたところ」を出す・隠す。すべての変換のタブで同じ">
          変えたところ {notesOn ? "オン" : "オフ"}
        </button>
        <button disabled={!r?.code} onClick={copy} title="書き直したコードをコピーする">
          {copied ? "コピーした" : "コピー"}
        </button>
      </div>

      {ai && editing && <RulesEditor kind="easy" onClose={() => setEditing(false)} />}

      {err && <p class="convert-msg error">{err}</p>}
      {pending && <p class="convert-msg">Claude が書き直しています（長いファイルは数分かかります）。{r?.code ? "前の結果を出しています。" : ""}</p>}
      {r?.status === "error" && <p class="convert-msg error">作れませんでした: {r.error}</p>}
      {r?.status === "done" && (st?.sourceChanged || st?.rulesChanged) && (
        <p class="convert-msg warn">
          {st.sourceChanged ? "作ったあとに元のファイルが変わりました。" : ""}
          {st.rulesChanged ? "作ったあとにルールが変わりました。" : ""}
          {st.sourceChanged && diffOn ? "差分は今のファイルと比べています。" : ""}
          <button class="link" onClick={start}>
            作り直す
          </button>
        </p>
      )}
      {ai && r?.status === "done" && <p class="convert-msg sub">{new Date(r.createdAt).toLocaleString()} に作成（{r.model}）。Claude が書き直したものなので、動きが元と同じとは限りません。</p>}

      {notesOn && notesHtml && (
        <details class="convert-notes" open>
          <summary>変えたところ</summary>
          <div class="md" ref={notesRef} onClick={onNotesClick} dangerouslySetInnerHTML={{ __html: notesHtml }} />
        </details>
      )}

      {pairs && (
        <div class="code-body split" onMouseDown={pickSide}>
          {pairs.map(([a, b], i) =>
            folding.hidden(i + 1) ? (
              foldBar(i + 1)
            ) : (
              <div class="gd-pair" key={i} data-row={i + 1}>
                <Half row={a} n={a?.a} />
                <Half row={b} n={b?.b} />
              </div>
            ),
          )}
        </div>
      )}
      {rows && !pairs && (
        <div class="code-body convert-diff">
          {rows.map((x, i) => folding.hidden(i + 1) ? foldBar(i + 1) : (
            <div class={`line ${x.kind === "add" ? "diff-add" : x.kind === "del" ? "diff-del" : ""}`} key={i} data-row={i + 1}>
              <span class="dsign">{x.kind === "add" ? "+" : x.kind === "del" ? "−" : ""}</span>
              <span class="ln" title="元のコードの行">{x.a !== undefined ? x.a + 1 : ""}</span>
              <span class="ln" title="変換したあとの行">{x.b !== undefined ? x.b + 1 : ""}</span>
              <code dangerouslySetInnerHTML={{ __html: x.html || " " }} />
            </div>
          ))}
        </div>
      )}
      {!rows && lines.length > 0 && (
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

/** 左右に分けたときの片側。相手だけにある行は空ける */
function Half({ row, n }: { row: Row | null; n: number | undefined }) {
  if (!row || n === undefined) return <div class="gd-half blank" />;
  return (
    <div class={`gd-half ${row.kind}`}>
      <span class="ln">{n + 1}</span>
      <code dangerouslySetInnerHTML={{ __html: row.html || " " }} />
    </div>
  );
}

/** ルールの md を直す。保存すると、次の変換から効く */
function RulesEditor({ kind, onClose }: { kind: "easy"; onClose: () => void }) {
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
  const dirty = rules !== null && text !== rules.text;
  return (
    <div class="convert-rules">
      <p class="sub">
        「{CONVERT_LABEL[kind]}」のルール。ファイルは <code>{rules?.file ?? "…"}</code> にあり、エディタで直しても同じです（変換のたびに読み直します。git で管理しているので、前の中身に戻すときは git で）。
      </p>
      <textarea value={text} onInput={(e) => setText(e.currentTarget.value)} spellcheck={false} rows={18} />
      <div class="convert-rules-bar">
        <button disabled={!dirty} onClick={save}>
          保存
        </button>
        <button onClick={onClose}>閉じる</button>
        <span class="sub">{dirty ? "保存していない変更があります" : msg}</span>
      </div>
    </div>
  );
}
