// 「Git」タブで押したファイルの差分（真ん中のタブ）。ステージ済みなら前のコミットと、そうでなければステージと比べる。
import { useEffect, useMemo, useState } from "preact/hooks";
import type { GitDiff } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { around, headingAbove } from "../../lib/fold.ts";
import { highlight } from "../../lib/highlight.ts";
import { pickSide } from "../../lib/pick-side.ts";
import { FileIcon } from "../files/FileIcon.tsx";
import { FoldBar, FoldToggle, useFold } from "../viewer/Fold.tsx";
import { useDiffFold, useDiffSplit } from "../viewer/preferences.ts";
import { useWorkspace } from "../workspace/context.ts";
import { gitDiffKey, toPairs, toRows, type Hunk, type Row } from "./diff-rows.ts";

export function GitDiffView({ path, staged }: { path: string; staged: boolean }) {
  const ws = useWorkspace();
  const [diff, setDiff] = useState<GitDiff | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [split, setSplit] = useDiffSplit();
  const [fold, setFold] = useDiffFold(true);
  useEffect(() => {
    let alive = true;
    api.gitDiff(ws.id, path, staged).then(
      (d) => alive && (setDiff(d), setError("")),
      (e) => alive && setError((e as Error).message),
    );
    return () => void (alive = false);
  }, [ws.id, path, staged, ws.git]);

  const move = async () => {
    setBusy(true);
    try {
      await (staged ? api.gitUnstage : api.gitStage)(ws.id, { paths: [path] });
      ws.openMap(gitDiffKey(path, !staged));
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  const other = ws.git?.files.some((f) => f.path === path && f.staged !== staged);
  // 新しい・消したファイルは片側が全部空くので、分けない
  const canSplit = diff?.status !== "added" && diff?.status !== "deleted";
  return (
    <div class="git-diff">
      <div class="code-head">
        <FileIcon path={path} />
        <span class="path">
          {diff?.oldPath && <small class="sub">{diff.oldPath} → </small>}
          {path}
        </span>
        <span class={`git-side ${staged ? "staged" : ""}`}>{staged ? "ステージ済みの変更" : "まだステージに入れていない変更"}</span>
        <span class="spacer" />
        {canSplit && (
          <button class="toggle" aria-pressed={split} onClick={() => setSplit(!split)} title="左に変わる前、右に変わった後を並べる">
            分割
          </button>
        )}
        {canSplit && diff?.whole && <FoldToggle on={fold} onChange={setFold} />}
        {diff && !diff.gone && (
          <button onClick={move} disabled={busy}>
            {staged ? "− ステージから外す" : "＋ ステージに入れる"}
          </button>
        )}
        {diff?.status !== "deleted" && ws.fileSet.has(path) && (
          <button class="link" onClick={() => ws.openFile(path)} title="今のファイルを開く（質問・メモはこちらで）">
            ファイルを開く
          </button>
        )}
      </div>
      {error && <p class="error git-msg">{error}</p>}
      {!diff && !error && <p class="empty sub">読み込み中…</p>}
      {diff?.gone && (
        <p class="empty sub">
          ここに出す変更は、もうありません。
          {other && (
            <button class="link" onClick={() => ws.openMap(gitDiffKey(path, !staged))}>
              {staged ? "まだステージに入れていない変更" : "ステージ済みの変更"}を見る
            </button>
          )}
        </p>
      )}
      {diff?.secret && <p class="empty sub">秘匿ファイルのようなので、中身は出しません。</p>}
      {diff?.binary && <p class="empty sub">画像などの、文字ではないファイルか、大きすぎるファイルです。</p>}
      {diff && !diff.gone && !diff.secret && !diff.binary && !diff.hunks.length && <p class="empty sub">中身の変更はありません（名前や、実行の許可などだけの変更です）。</p>}
      {diff?.hunks.map((h, i) => <HunkView key={i} hunk={h} path={path} split={split && canSplit} whole={!!diff.whole} fold={fold && canSplit && !!diff.whole} />)}
      {diff?.truncated && <p class="empty sub">長いので、途中までです。</p>}
    </div>
  );
}

function HunkView({ hunk, path, split, whole, fold }: { hunk: Hunk; path: string; split: boolean; whole: boolean; fold: boolean }) {
  const rows = useMemo(() => toRows(hunk), [hunk]);
  // 色付けは、変わる前・変わった後のそれぞれを続いた文として行う（複数行のコメントなどのため）
  const html = useMemo(() => {
    const m = new Map<Row, string>();
    for (const side of ["del", "add"] as const) {
      const rs = rows.filter((r) => r.kind === side || r.kind === "same");
      highlight(rs.map((r) => r.text).join("\n"), path).forEach((h, i) => rs[i] && m.set(rs[i]!, h));
    }
    return m;
  }, [rows, path]);
  const pairs = useMemo(() => (split ? toPairs(rows) : null), [rows, split]);
  // たたむ計算は、画面に出す行（1 から）でする
  const shown: (readonly [Row | null, Row | null])[] = pairs ?? rows.map((r) => [r, r]);
  const keep = shown.flatMap(([a, b], i) => ((a ?? b)!.kind === "add" || (a ?? b)!.kind === "del" ? [around(i + 1)] : []));
  const folding = useFold(fold, shown.length, keep, [], String(split));
  const foldBar = (n: number) => {
    const span = folding.at(n);
    return span && <FoldBar key={`fold-${n}`} span={span} total={shown.length} heading={headingAbove((k) => shown[k - 1]?.[1]?.text, span.end)} onOpen={folding.open} />;
  };
  const code = (r: Row) => (html.has(r) ? <code dangerouslySetInnerHTML={{ __html: html.get(r) || " " }} /> : <code class="sub">{r.text}</code>);
  /** すぐ後ろに「ファイルの終わりに改行が無い」が付く行（左右に分けると、その行は出ないので、字を添える） */
  const noted = useMemo(() => new Set(rows.filter((_, i) => rows[i + 1]?.kind === "note")), [rows]);
  const half = (r: Row | null, side: "old" | "new") =>
    r ? (
      <div class={`gd-half ${r.kind}`}>
        <span class="ln">{r[side]}</span>
        <div>
          {code(r)}
          {noted.has(r) && <small class="sub">（ファイルの終わりに改行が無い）</small>}
        </div>
      </div>
    ) : (
      <div class="gd-half blank" />
    );
  return (
    <div class="gd-hunk" onMouseDown={pickSide}>
      {!whole && (
        <div class="gd-title">
          {rows.find((r) => r.new)?.new ?? hunk.newStart} 行目から <span>{hunk.title}</span>
        </div>
      )}
      {pairs
        ? pairs.map(([a, b], i) =>
            folding.hidden(i + 1) ? (
              foldBar(i + 1)
            ) : (
              <div key={i} class="gd-pair" data-row={i + 1}>
                {half(a, "old")}
                {half(b, "new")}
              </div>
            ),
          )
        : rows.map((r, i) =>
            folding.hidden(i + 1) ? (
              foldBar(i + 1)
            ) : (
              <div key={i} class={`gd-row ${r.kind}`} data-row={i + 1}>
                <span class="ln">{r.old}</span>
                <span class="ln">{r.new}</span>
                <span class="gd-sign">{r.kind === "add" ? "+" : r.kind === "del" ? "−" : ""}</span>
                {code(r)}
              </div>
            ),
          )}
    </div>
  );
}
