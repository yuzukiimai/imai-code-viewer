// 上の帯の「ブランチ ▾」。PR/MR・ブランチの一覧を出し、選んだものを取り出して別のタブで開く。
// - 取り出したもののタブでは「元のフォルダに戻る」。手元の既定のブランチが origin より古ければ知らせる
// - 開いている PR/MR・最近 merge されたもの（元 → 先・merge の日）・手元のブランチ・origin のブランチを分けて出す
// - 絞り込みに番号（12・#12・!12）を入れると、一覧に無い PR/MR（古い merge 済み・close 済み）も開ける
// - 取り出したもの（子のプロジェクト）の、開く・取り出し直す・片付け（まとめて選んで消す）もここで行う
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { FetchResult, OpenCheckoutBody, ProjectInfo, RefsResult, ReviewRequest } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { ConfirmButton } from "../../components/ConfirmButton.tsx";
import { useWorkspace } from "../workspace/context.ts";
import { useRefreshCheckout } from "./ChangesPage.tsx";
import { backToParent, branchTabKey, openInNamedTab, requestTabKey } from "./open-tab.ts";
import { TidyDialog } from "./TidyDialog.tsx";

const MAX_BRANCHES = 60;

/** 日付はどこも同じ書き方にする（今年なら 12/10、ほかの年なら 2025/12/10） */
const when = (s: string | undefined) => {
  const d = s ? new Date(s) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  return d.getFullYear() === new Date().getFullYear() ? `${d.getMonth() + 1}/${d.getDate()}` : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
};
/** 行の下の段（だれ・いつ・中身）。空のものは飛ばして「 · 」でつなぐ */
const meta = (...parts: (string | undefined | false)[]) => parts.filter(Boolean).join(" · ");
const STATE_TAG = { merged: "（merge 済み）", closed: "（close 済み）", open: "" } as const;

export function BranchMenu() {
  const ws = useWorkspace();
  const [open, setOpen] = useState(false);
  const [refs, setRefs] = useState<RefsResult | null>(null);
  const [error, setError] = useState("");
  /** いま取り出しているもの（その行に「取り出し中…」を出す） */
  const [busy, setBusy] = useState<string | null>(null);
  /** 「最新を取ってくる」の結果。一覧を開いている間だけ出す */
  const [fetched, setFetched] = useState<FetchResult | null>(null);
  const [filter, setFilter] = useState("");
  const [tidy, setTidy] = useState(false);
  /** 一覧を開く前から、帯のボタンに今のブランチの名前を出す */
  const [branch, setBranch] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  // 一覧の幅は、いちばん長い行に合わせる。画面の右端を越えるときだけ、右端までにする（その分は … で省く）
  useLayoutEffect(() => {
    const el = popRef.current;
    if (el) el.style.maxWidth = `${Math.max(360, innerWidth - el.getBoundingClientRect().left - 12)}px`;
  });
  const project = ws.project;
  const re = useRefreshCheckout();

  const load = () =>
    api
      .refs(ws.id)
      .then((r) => (setRefs(r), setError("")))
      .catch((e) => setError(e.message));

  useEffect(() => {
    if (!open) return;
    load();
    // 外を押したら閉じる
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
  }, [open, ws.id]);

  useEffect(() => {
    if (!project?.isGit || project.checkout || ws.changes) return;
    api.branch(ws.id).then((r) => setBranch(r.branch)).catch(() => {});
  }, [ws.id, project?.isGit, !!ws.changes]);

  if (!project?.isGit) return null;

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const parentId = project.parentId ?? project.id;
  const co = project.checkout;
  const isCurrent = (body: OpenCheckoutBody) =>
    !!co && (body.kind === "request" ? co.kind === "request" && co.number === body.number : co.kind === "branch" && co.label === body.name);
  const openRef = (key: string, body: OpenCheckoutBody) =>
    // いま見ているものを選んだら、最新か調べる（新しいコミットがあれば読み直す）
    isCurrent(body) ? (setOpen(false), void re.refresh()) :
    run(key, async () => {
      const what = body.kind === "request" ? `${refs?.mark ?? "#"}${body.number}` : body.name;
      const tab = body.kind === "request" ? requestTabKey(parentId, body.number) : branchTabKey(parentId, body.name);
      const p = await openInNamedTab(tab, what, () => api.openCheckout(ws.id, body), ws.id);
      if (p.id === ws.id) ws.nav.say(`${what} は、いま見ているものです`);
      else setOpen(false);
    });

  const f = filter.trim().toLowerCase();
  const hit = (...s: (string | undefined)[]) => !f || s.some((x) => x?.toLowerCase().includes(f));
  const mark = refs?.mark ?? "#";

  const requestRow = (r: ReviewRequest) => {
    const key = `r${r.number}`;
    return (
      <li key={key}>
        <button class="ref-item" disabled={!!busy} onClick={() => openRef(key, { kind: "request", number: r.number })} title={r.title}>
          <span class="ref-line">
            <span class="ref-num">
              {mark}
              {r.number}
            </span>
            {r.draft && <span class="ref-draft">下書き</span>}
            <span class="ref-title">{r.title}</span>
          </span>
          <small class="ref-meta">{busy === key ? "取り出し中…" : meta(r.author, r.mergedAt && `${when(r.mergedAt)} に merge`, `${r.source} → ${r.target}`)}</small>
        </button>
      </li>
    );
  };

  const childRow = (c: ProjectInfo) => {
    const co = c.checkout!;
    const key = `c${c.id}`;
    const here = c.id === ws.id;
    return (
      <li key={c.id} class={here ? "here" : ""}>
        <button
          class="ref-item"
          disabled={!!busy}
          onClick={() =>
            here
              ? (setOpen(false), void re.refresh())
              : c.missing
              ? openRef(key, co.kind === "request" ? { kind: "request", number: co.number! } : { kind: "branch", name: co.label })
              : (window.open(`/p/${encodeURIComponent(c.id)}`, `icv-${(co.kind === "request" ? requestTabKey(parentId, co.number ?? 0) : branchTabKey(parentId, co.label)).replace(/[^\w.-]+/g, "-")}`), setOpen(false))
          }
          title={here ? "いま見ているもの。押すと、最新か調べる" : c.missing ? "フォルダを消してあります。押すと取り出し直します" : "別のタブで開く"}
        >
          <span class="ref-line">
            <span class={co.kind === "request" ? "ref-num" : "ref-branch"}>{co.label}</span>
            {here && <span class="ref-draft now">見ているもの</span>}
            {c.missing && <span class="ref-draft">データだけ</span>}
            <span class="ref-title">{co.kind === "request" ? (co.title ?? "") : ""}</span>
          </span>
          <small class="ref-meta">{busy === key ? "取り出し中…" : meta(co.author, co.fetchedAt && `${when(co.fetchedAt)} に取り出し`)}</small>
        </button>
        {!c.missing && (
          <ConfirmButton
            label="フォルダを消す"
            onConfirm={() => run(key, async () => {
              await api.removeCheckout(c.id, false);
              if (here) location.href = `/p/${encodeURIComponent(project.parentId ?? "")}`;
              await load();
            })}
          />
        )}
        <ConfirmButton
          label="データも消す"
          onConfirm={() => run(key, async () => {
            await api.removeCheckout(c.id, true);
            if (here) location.href = `/p/${encodeURIComponent(project.parentId ?? "")}`;
            await load();
          })}
        />
      </li>
    );
  };

  // 比べる元のブランチ（develop など）は、一覧に出さず「…（手元のフォルダ）に戻る」にまとめる
  const baseName = refs?.base;
  const branches = (refs?.branches ?? []).filter((b) => b.name !== baseName && b.name !== `origin/${baseName}` && hit(b.name, b.subject, b.author));
  const kindName = (co?.host ?? refs?.host) === "gitlab" ? "MR" : "PR";
  // 帯のボタン: 「!62（merge 済み） 題」「x（手元）」
  const label = co
    ? co.kind === "request"
      ? `${co.label}${co.state ? STATE_TAG[co.state] : ""} ${(co.title ?? "").replace(/^Draft:\s*/i, "")}`
      : co.label
    : ws.changes
      ? `${ws.changes.branch ?? "（ブランチの外）"}（手元）`
      : (refs?.current ?? branch ?? "ブランチ");
  const longLabel = co
    ? co.kind === "request"
      ? `${co.label} ${co.title ?? ""}${co.author ? `（${co.author}）` : ""}${co.state ? STATE_TAG[co.state] : ""}`
      : co.label
    : label;
  const numberAsked = filter.trim().match(/^[#!]?(\d+)$/);
  // 番号でなければ、ブランチ名として開ける（一覧に無いものも）
  const nameAsked = !numberAsked && /^[\w./-]+$/.test(filter.trim()) && !(refs?.branches ?? []).some((b) => b.name === filter.trim()) ? filter.trim() : null;
  const home = !refs?.current || refs.current === baseName ? `${baseName ?? "既定のブランチ"}（手元のフォルダ）` : `手元のフォルダ（いまは ${refs.current}）`;
  const branchRow = (b: RefsResult["branches"][number]) => {
    const key = `b${b.name}`;
    return (
      <li key={key}>
        <button class="ref-item" disabled={!!busy} onClick={() => openRef(key, { kind: "branch", name: b.name })} title={b.subject}>
          <span class="ref-line">
            {/* origin のものは、見出しで分かるので origin/ を省く */}
            <span class="ref-branch">{b.remote ? b.name.replace(/^origin\//, "") : b.name}</span>
            {b.name === refs?.current && <span class="ref-draft now">今のフォルダ</span>}
          </span>
          <small class="ref-meta">{busy === key ? "取り出し中…" : meta(b.author, when(b.date), b.subject)}</small>
        </button>
      </li>
    );
  };
  const branchSection = (title: string, hint: string, list: RefsResult["branches"], empty: string) => (
    <section>
      <Heading title={title} n={list.length} hint={hint} />
      {list.length ? <ul class="ref-list">{list.slice(0, MAX_BRANCHES).map(branchRow)}</ul> : <p class="empty">{empty}</p>}
      {list.length > MAX_BRANCHES && <p class="empty">ほか {list.length - MAX_BRANCHES} 件。絞ってください</p>}
    </section>
  );

  return (
    <div class="branch-menu" ref={boxRef}>
      <button
        class="link branch-btn"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        title={ws.changes ? `いま見ているもの: ${longLabel}\n押すと、ほかのブランチ・${kindName}に切り替えられる` : `ほかのブランチや ${kindName}（他の人の実装）を見る。差分も出る`}
      >
        ⎇ {label} ▾
      </button>
      {open && (
        <div class="branch-pop" ref={popRef}>
          <div class="branch-pop-head">
            <input value={filter} placeholder={`${kindName} の番号・題・ブランチ名で絞る（番号かブランチ名を入れると、一覧に無いものも開ける）`} autoFocus onInput={(e) => setFilter(e.currentTarget.value)} />
            <button
              disabled={!!busy}
              onClick={() =>
                run("fetch", async () => {
                  setFetched(null);
                  const r = await api.fetchRefs(ws.id);
                  await load();
                  setFetched(r);
                })
              }
              title="git fetch で最新のブランチを取ってくる"
            >
              {busy === "fetch" ? "取ってきています…" : "最新を取ってくる"}
            </button>
          </div>
          {error && <p class="error">{error}</p>}
          {fetched && <FetchNote r={fetched} onClose={() => setFetched(null)} />}
          {!refs && !error && <p class="empty">読み込み中…</p>}
          {refs && (
            <div class="branch-pop-body">
              <p class="branch-now">いま見ているもの: {longLabel}</p>
              <p class="sub branch-note">選ぶと、今のフォルダを切り替えずに別のフォルダへ取り出し、別のタブで開きます（見るだけ。手元のファイルは変えない）。</p>
              {project.parentId && (
                <button class="link back-parent" onClick={() => backToParent(parentId)} title="このタブを開いた元のフォルダのタブがあれば、そちらへ移ってこのタブを閉じる">
                  ← {home}に戻る
                </button>
              )}
              {co && (
                <button class="link back-parent" disabled={re.busy} onClick={() => (setOpen(false), void re.refresh())}>
                  {re.busy ? "取り直しています…" : `最新を取り直す（${co.host === "gitlab" ? "GitLab" : co.host === "github" ? "GitHub" : "origin"} から。${co.kind === "request" ? `${kindName}にコミットが足されたとき` : "ブランチにコミットが足されたとき"}）`}
                </button>
              )}
              {re.error && <p class="error">{re.error}</p>}
              {refs.defaultBranch && refs.defaultBranch.behind > 0 && (
                <p class="sub branch-note warn">
                  手元の {refs.defaultBranch.name} は、origin/{refs.defaultBranch.name} より {refs.defaultBranch.behind} コミット古い。手元で git pull すると最新になる（origin の最新は「最新を取ってくる」で確かめられる）
                </p>
              )}
              {refs.defaultBranch && refs.defaultBranch.ahead > 0 && (
                <p class="sub branch-note">手元の {refs.defaultBranch.name} には、origin に無いコミットが {refs.defaultBranch.ahead} 個ある</p>
              )}
              {numberAsked && refs.host && (
                <ul class="ref-list">
                  <li>
                    <button class="ref-item" disabled={!!busy} onClick={() => openRef(`r${numberAsked[1]}`, { kind: "request", number: Number(numberAsked[1]) })}>
                      <span class="ref-num">
                        {mark}
                        {numberAsked[1]}
                      </span>
                      <span class="ref-title">を開く（{refs.host === "github" ? "PR" : "MR"} の番号。一覧に無い merge 済み・close 済みのものも）</span>
                      <small>{busy === `r${numberAsked[1]}` ? "取り出し中…" : ""}</small>
                    </button>
                  </li>
                </ul>
              )}
              {nameAsked && (
                <ul class="ref-list">
                  <li>
                    <button class="ref-item" disabled={!!busy} onClick={() => openRef(`b${nameAsked}`, { kind: "branch", name: nameAsked })} title="一覧に無いブランチも開ける（origin/ を付けると origin のもの）">
                      <span class="ref-branch">{nameAsked}</span>
                      <span class="ref-title">というブランチを開く</span>
                      <small>{busy === `b${nameAsked}` ? "取り出し中…" : ""}</small>
                    </button>
                  </li>
                </ul>
              )}
              {refs.children.length > 0 && (
                <section>
                  <Heading title="取り出したもの" n={refs.children.length} hint="別のフォルダに取り出して開いたもの">
                    <button class="link tidy-open" onClick={() => setTidy(true)} title="取り出した PR/MR・ブランチのフォルダや、質問・メモを、まとめて選んで消す">
                      片付ける…
                    </button>
                  </Heading>
                  <ul class="ref-list">{refs.children.filter((c) => hit(c.checkout?.label, c.checkout?.title)).map(childRow)}</ul>
                </section>
              )}
              {refs.hostError && <p class="error">{refs.hostError}</p>}
              {refs.host && (
                <section>
                  <Heading title={`開いている ${kindName}`} n={refs.open.length} hint={`まだ merge されていない ${kindName}`} />
                  {refs.open.length ? <ul class="ref-list">{refs.open.filter((r) => hit(`${r.number}`, r.title, r.source, r.author)).map(requestRow)}</ul> : <p class="empty">ありません</p>}
                </section>
              )}
              {refs.merged.length > 0 && (
                <section>
                  <Heading title={`merge 済みの ${kindName}`} n={refs.merged.length} hint={`最近 merge されたもの（新しい順に 20 個まで）`} />
                  <ul class="ref-list">{refs.merged.filter((r) => hit(`${r.number}`, r.title, r.source, r.author)).map(requestRow)}</ul>
                </section>
              )}
              {branchSection("手元のブランチ", "このパソコンにあるブランチ（自分の実装中のものなど。新しい順）", branches.filter((b) => !b.remote), `ありません${baseName ? `（${baseName} だけ）` : ""}`)}
              {branchSection(
                "origin のブランチ",
                `${refs.host === "gitlab" ? "GitLab" : refs.host === "github" ? "GitHub" : "origin"} にあるブランチ（origin/。ほかの人のものも。新しい順）`,
                branches.filter((b) => b.remote),
                "ありません",
              )}
            </div>
          )}
        </div>
      )}
      {tidy && refs && (
        <TidyDialog
          items={refs.children}
          openNumbers={new Set(refs.open.map((r) => r.number))}
          currentId={ws.id}
          parentId={parentId}
          onChanged={load}
          onClose={() => setTidy(false)}
        />
      )}
    </div>
  );
}

/** 「最新を取ってくる」の結果。新しいものが無ければ「最新です」、あれば何が変わったか */
function FetchNote({ r, onClose }: { r: FetchResult; onClose: () => void }) {
  const list = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join("・")} ほか ${names.length - 3} 個` : names.join("・"));
  return (
    <div class={`fetch-note ${r.upToDate ? "ok" : "new"}`} role="status">
      <span class="fetch-icon">{r.upToDate ? "✓" : "↓"}</span>
      <div>
        {r.upToDate ? (
          <strong>最新です（origin に新しいコミット・ブランチはありません）</strong>
        ) : (
          <>
            <strong>新しいものを取ってきました</strong>
            {r.updated.length > 0 && <div>コミットが増えたブランチ（{r.updated.length}）: {list(r.updated)}</div>}
            {r.added.length > 0 && <div>新しいブランチ（{r.added.length}）: {list(r.added)}</div>}
            {r.removed.length > 0 && <div>origin で消えたブランチ（{r.removed.length}）: {list(r.removed)}</div>}
          </>
        )}
      </div>
      <button class="ptab-x" aria-label="閉じる" title="閉じる" onClick={onClose}>
        ×
      </button>
    </div>
  );
}

/** 一覧の見出し。どれも「名前 + 数」の同じ形にし、説明はマウスを置くと出す */
function Heading({ title, n, hint, children }: { title: string; n: number; hint: string; children?: ComponentChildren }) {
  return (
    <h3 class="ref-head" title={hint}>
      <span>{title}</span>
      <span class="ref-count">{n}</span>
      {children}
    </h3>
  );
}
