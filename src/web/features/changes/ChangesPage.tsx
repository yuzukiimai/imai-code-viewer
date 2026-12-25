// 真ん中の「変更」タブ。ブランチ・PR/MR で、比べる元から何が変わったかを、上から順に並べる:
// 題 → 比べる元 → 数 → まとめ（Claude）→ この変更が効くところ → 説明 → コメント → 変わったコード（読む順）→ 設定 → テスト → 文書 → 自動 → コミット → 変更への質問
/** 取り出した PR/MR・ブランチを、ホストから取り直す。新しいコミットが無ければ「最新です」と知らせるだけ */
export function useRefreshCheckout() {
  const ws = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const refresh = async () => {
    const co = ws.project?.checkout;
    if (!co) return;
    setBusy(true);
    setError("");
    try {
      const r = await api.refreshCheckout(ws.id);
      if (r.upToDate) {
        ws.nav.say(`${co.label} は最新です（新しいコミットはありません）`);
        setBusy(false);
        return;
      }
      // 組み立て直したので、読み直す（ブランチから PR/MR になったときは、そちらを開く）
      if (r.project.id !== ws.id) location.href = `/p/${encodeURIComponent(r.project.id)}`;
      else location.reload();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return { busy, error, refresh };
}

// 欄を開いているかはブラウザが覚える（icv.csec）。
import { createContext, type ComponentChildren } from "preact";
import { useContext, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { CHANGE_KIND_ORDER, fileKind } from "../../../shared/file-kind.ts";
import type { LayerColor } from "../../../shared/layout.ts";
import type { ChangedFile, ReviewThread } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { markdownToHtml } from "../../lib/markdown/render.ts";
import { ChangeImpact } from "../feature-scope/FeatureMenu.tsx";
import { useRichContent } from "../markdown/useRichContent.ts";
import { AskAbout } from "../threads/AskAbout.tsx";
import { ThreadView } from "../threads/ThreadView.tsx";
import { setStored, useStored } from "../../lib/stored.ts";
import { useWorkspace } from "../workspace/context.ts";
import { ReviewPlaces, ReviewThreadView } from "./ReviewThreadView.tsx";
import { SummaryView } from "./SummaryView.tsx";

export const STATUS_TAG: Record<ChangedFile["status"], { short: string; title: string }> = {
  added: { short: "追加", title: "このブランチで新しく作ったファイル" },
  modified: { short: "変更", title: "このブランチで中身を変えたファイル" },
  renamed: { short: "名前", title: "このブランチで名前（場所）を変えたファイル" },
  deleted: { short: "削除", title: "このブランチで消したファイル" },
};

// 欄を開いているか（覚えていなければ、それぞれの最初の状態）
const CSEC = "icv.csec";
const parseCsec = (raw: string | null): Record<string, boolean> => {
  try {
    return JSON.parse(raw ?? "{}");
  } catch {
    return {};
  }
};
const saveCsec = (id: string, v: boolean) => setStored(CSEC, JSON.stringify({ ...parseCsec(localStorage.getItem(CSEC)), [id]: v }));

type GlFilter = "open" | "done" | "all";
const GL_FILTER = "icv.glFilter";
const readGlFilter = (raw: string | null): GlFilter => (raw === "done" || raw === "all" ? raw : "open");

/** コメントの欄を開き、その指摘が絞り込みで隠れないようにする（質問の一覧から移るとき） */
export function showReviewSection(t: ReviewThread) {
  saveCsec("review", true);
  if (readGlFilter(localStorage.getItem(GL_FILTER)) !== (t.resolved ? "done" : "open")) setStored(GL_FILTER, "all");
}

function Sec({ id, open, title, children }: { id: string; open: boolean; title: ComponentChildren; children: ComponentChildren }) {
  const [all] = useStored(CSEC, parseCsec, JSON.stringify);
  const isOpen = all[id] ?? open;
  return (
    <details
      class="csec"
      open={isOpen}
      onToggle={(e) => {
        const v = (e.currentTarget as HTMLDetailsElement).open;
        if (v !== isOpen) saveCsec(id, v);
      }}
    >
      <summary>{title}</summary>
      {isOpen && children}
    </details>
  );
}

/** 変わったファイルの 1 行: 色札・パス・増えた行と減った行・その比の棒 */
/** ファイルごとの「何が変わったか」（関数・型・定数などの名前の単位。サーバーで作る） */
type Syms = Record<string, { items: { change: "add" | "mod" | "del"; text: string }[]; more: number }>;
const SymsContext = createContext<Syms | null>(null);

export function ChangeRow({ f, comments }: { f: ChangedFile; comments?: number }) {
  const ws = useWorkspace();
  const w = Math.max(1, f.added + f.removed);
  const sy = useContext(SymsContext)?.[f.path];
  return (
    <>
    <div class="cfile" data-chg-path={f.path}>
      <span class={`dft ${f.status}`} title={STATUS_TAG[f.status].title}>
        {STATUS_TAG[f.status].short}
      </span>
      <button class="link cpath" onClick={() => ws.openFile(f.path)} title={f.status === "deleted" ? "消したファイル。押すと元の中身を出す" : "開く（変わる前の行は赤、増えた行は緑）"}>
        {f.path}
      </button>
      {f.oldPath && <span class="cfrom">← {f.oldPath}</span>}
      {comments ? (
        <span class="count" title="未解決のコメント">
          {comments}
        </span>
      ) : null}
      <span class="cnum">
        {f.binary ? (
          "画像など"
        ) : (
          <>
            <span class="p">+{f.added}</span> <span class="m">−{f.removed}</span>
          </>
        )}
      </span>
      {!f.binary && (
        <span class="cbar" title={`+${f.added} −${f.removed}`}>
          <i class="p" style={{ width: `${(f.added / w) * 100}%` }} />
          <i class="m" style={{ width: `${(f.removed / w) * 100}%` }} />
        </span>
      )}
    </div>
    <ReviewPlaces path={f.path} />
    {!!sy?.items.length && (
      <ul class="csym">
        {sy.items.map((x, i) => (
          <li key={i} class={x.change}>
            {x.text}
          </li>
        ))}
        {sy.more > 0 && <li class="more">ほか {sy.more} 件</li>}
      </ul>
    )}
    </>
  );
}

// 読む順: データ・外とのやり取り → 決まり・型 → 仕事の手順 → 入口 → 画面 → そのほか（置き場所の色で決める）
const COLOR_RANK: Record<LayerColor, number> = { data: 0, rule: 1, work: 2, entry: 3, view: 4, other: 5 };

function CodeFiles({ files, comments }: { files: ChangedFile[]; comments: Map<string, number> }) {
  const ws = useWorkspace();
  const groups = useMemo(() => {
    const rows = files.map((f) => {
      const l = ws.layout.layerOf(f.path);
      return { f, name: l?.name ?? "そのほか", rank: l ? COLOR_RANK[l.color] * 1000 + ws.layout.layerRank(f.path) : 99_999 };
    });
    rows.sort((a, b) => a.rank - b.rank || a.f.path.localeCompare(b.f.path));
    const out: { name: string; files: ChangedFile[] }[] = [];
    for (const r of rows) {
      const last = out[out.length - 1];
      if (last && last.name === r.name) last.files.push(r.f);
      else out.push({ name: r.name, files: [r.f] });
    }
    return out;
  }, [files, ws.layout]);
  if (!files.length) return <p class="cnote">コードの変更はありません。</p>;
  return (
    <>
      {groups.map((g) => (
        <div key={g.name}>
          <div class="cgroup">{g.name}</div>
          {g.files.map((f) => (
            <ChangeRow key={f.path} f={f} comments={comments.get(f.path)} />
          ))}
        </div>
      ))}
    </>
  );
}

function ReviewSection() {
  const ws = useWorkspace();
  const host = ws.project?.checkout?.host === "gitlab" ? "GitLab" : "GitHub";
  const kind = ws.project?.checkout?.host === "gitlab" ? "MR" : "PR";
  const [f, setF] = useStored<GlFilter>(GL_FILTER, readGlFilter);
  const r = ws.review;
  const all = r?.threads ?? [];
  const open = all.filter((t) => !t.resolved);
  const done = all.filter((t) => t.resolved);
  const xs = f === "done" ? done : f === "all" ? all : open;
  const chip = (k: GlFilter, label: string, n: number) => (
    <button
      type="button"
      class={`chip ${f === k ? "on" : ""}`}
      onClick={() => setF(k)}
    >
      {label}（{n}）
    </button>
  );
  const info = r?.fetchedAt ? `${new Date(r.fetchedAt).toLocaleString("ja-JP", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })} に ${host} から読んだもの` : "";
  return (
    <Sec id="review" open title={`${kind} のコメント（${r ? `未解決 ${open.length} / ${all.length}` : "…"}）`}>
      {!r ? (
        <p class="cnote">{host} から読んでいます…</p>
      ) : (
        <>
          <div class="glbar">
            {chip("open", "未解決", open.length)}
            {chip("done", "解決済み", done.length)}
            {chip("all", "すべて", all.length)}
            <button class="mini" disabled={ws.reviewBusy} onClick={() => ws.reloadReview(true)} title={`${host} から、この ${kind} のコメントを読み直す`}>
              {ws.reviewBusy ? "読んでいます…" : `${host} から読み直す`}
            </button>
          </div>
          {(r.error || info) && (
            <p class="cnote">
              {r.error && <span class="bad">{r.error}</span>}
              {r.error && info ? " · " : ""}
              {info}
            </p>
          )}
          {xs.length ? (
            xs.map((t: ReviewThread) => <ReviewThreadView key={t.id} thread={t} showPlace />)
          ) : (
            <p class="cnote">{all.length ? "この絞り込みに当たるコメントはありません。" : `この ${kind} にはコメントがありません。`}</p>
          )}
          <p class="cnote">見るだけです（返信や解決は {host} で）。行への指摘はコードの行の下にも出ます。「この指摘について質問」か、文字を選ぶと Claude に質問でき、答えはその指摘の下に出ます（コードの行の下でも同じ）。</p>
        </>
      )}
    </Sec>
  );
}

export function ChangesPage() {
  const ws = useWorkspace();
  const c = ws.changes;
  const co = ws.project?.checkout;
  const descRef = useRef<HTMLDivElement>(null);
  const onDescClick = useRichContent(descRef, [co?.description]);
  const { busy, error, refresh } = useRefreshCheckout();
  const comments = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of ws.review?.threads ?? []) if (t.path && !t.resolved) m.set(t.path, (m.get(t.path) ?? 0) + 1);
    return m;
  }, [ws.review]);
  const byKind = useMemo(() => {
    const m = new Map<string, ChangedFile[]>();
    for (const f of c?.files ?? []) {
      const k = fileKind(f.path);
      const kind = k === "other" ? "code" : k;
      m.set(kind, [...(m.get(kind) ?? []), f]);
    }
    return m;
  }, [c]);
  // 指摘への質問は、その指摘の下に出す
  const onReview = useMemo(() => new Set([...ws.reviewQuestions.values()].flat()), [ws.reviewQuestions]);
  const threads = ws.threads.filter((t) => t.page === "changes" && !t.sec && !onReview.has(t));
  // ファイルごとの「何が変わったか」は、差分が変わったら読み直す
  const [syms, setSyms] = useState<Syms | null>(null);
  const symKey = c ? `${c.headSha}:${c.baseSha}:${c.files.map((f) => `${f.path}+${f.added}-${f.removed}`).join(",")}` : "";
  useEffect(() => {
    if (!symKey) return;
    let alive = true;
    api
      .changeSymbols(ws.id)
      .then((r) => alive && setSyms(r.files))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [ws.id, symKey]);

  if (!c) return <p class="pane-empty">比べる元が無いので、差分はありません（既定のブランチに居るときなど）。上の「⎇ ブランチ ▾」から、ほかのブランチや PR/MR を選ぶと、ここに差分が出ます。</p>;
  const kind = co?.host === "gitlab" ? "MR" : "PR";
  const title = co ? (co.kind === "request" ? `${co.label} ${co.title ?? ""}` : co.label) : (c.branch ?? "（名前の無いブランチ）");
  const added = c.files.reduce((a, f) => a + f.added, 0);
  const removed = c.files.reduce((a, f) => a + f.removed, 0);
  return (
    <SymsContext.Provider value={syms}>
    <div class="changes" data-pq-page="changes" data-pq-ref="page">
      <h2>{title}</h2>
      <div class="cmeta">
        {[
          co?.author && `作った人: ${co.author}`,
          co?.source && (
            <>
              <code>{co.source}</code>
              {co.target && (
                <>
                  {" "}
                  → <code>{co.target}</code>
                </>
              )}
            </>
          ),
          co?.url && (
            <a href={co.url} target="_blank" rel="noreferrer">
              {co.host === "gitlab" ? "GitLab" : "GitHub"} で開く
            </a>
          ),
          co && (
            <button class="link" disabled={busy} onClick={refresh} title="ホストから最新のコミットを取り直す">
              {busy ? "取り直しています…" : "最新を取り直す"}
            </button>
          ),
        ]
          .filter(Boolean)
          .map((x, i) => (
            <span key={i}>
              {i > 0 && " · "}
              {x}
            </span>
          ))}
      </div>
      {error && <p class="error">{error}</p>}
      {co?.kind === "request" && co.state === "merged" && (
        <p class="cnote cstate">
          この {kind} は merge 済み{co.mergedAt ? `（${co.mergedAt.slice(0, 10)}）` : ""}。差分は、merge される前の {kind} の変更を出している。
        </p>
      )}
      {co?.kind === "request" && co.state === "closed" && <p class="cnote cstate">この {kind} は close 済み（merge されていない）。</p>}
      <p class="cnote">
        比べる元: {c.baseLabel}（<code>{c.baseSha.slice(0, 7)}</code>）。{kind} の「変更」と同じ範囲で、あとから比べる元に入ったほかの人の変更は含まない。
        {c.dirty > 0 && ` まだコミットしていない変更（${c.dirty} ファイル）も含む。`}
      </p>
      <p class="cnote">
        ファイル {c.files.length} 個 · <span class="plus">+{added}</span> <span class="minus">−{removed}</span> · コミット {c.commits.length} 個。ファイルを押すと、VS Code と同じく、変わる前の行が赤、増えた行が緑で出る（変わった単語は濃く光る）。
      </p>
      <Sec id="sum" open title={`この変更のまとめ（Claude）`}>
        <SummaryView />
      </Sec>
      <ChangeImpact />
      {co?.description?.trim() && (
        <Sec id="desc" open title={`${kind} の説明`}>
          <div class="cdesc">
            <div class="md" ref={descRef} onClick={onDescClick} dangerouslySetInnerHTML={{ __html: markdownToHtml(co.description, { dir: "", isFile: (p) => ws.fileSet.has(p), isDir: (p) => ws.dirSet.has(p) }) }} />
          </div>
        </Sec>
      )}
      {co?.kind === "request" && <ReviewSection />}
      <h3>変わったコード（読む順: DB・外とのやり取り → 決まり・型 → 仕事の手順 → 入口 → 画面）</h3>
      <CodeFiles files={byKind.get("code") ?? []} comments={comments} />
      {CHANGE_KIND_ORDER.filter((k) => byKind.has(k.kind)).map((k) => (
        <Sec key={k.kind} id={k.kind} open={k.open} title={`${k.label}（${byKind.get(k.kind)!.length}）`}>
          {byKind.get(k.kind)!.map((f) => (
            <ChangeRow key={f.path} f={f} comments={comments.get(f.path)} />
          ))}
        </Sec>
      ))}
      {c.commits.length > 0 && (
        <Sec id="commits" open={false} title={`コミット（${c.commits.length}）`}>
          {c.commits.map((x) => (
            <div class="ccommit" key={x.sha} title={x.sha}>
              <code>{x.sha.slice(0, 7)}</code>
              <span>{x.subject}</span>
              <small>
                {x.author} · {x.date.slice(0, 10)}
              </small>
            </div>
          ))}
        </Sec>
      )}
      <div class="chg-questions">
        <h3>
          変更への質問 {threads.length > 0 && <small class="sub">{threads.length}</small>}
        </h3>
        <AskAbout page="changes" button="この変更について質問" label="変更全体" />
        {[...threads].reverse().map((t) => (
          <ThreadView key={t.id} thread={t} />
        ))}
      </div>
    </div>
    </SymsContext.Provider>
  );
}
