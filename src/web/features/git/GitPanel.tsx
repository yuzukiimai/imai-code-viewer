// 左の「Git」タブ: ステージに入れる・外す、コミット、push、pull（VS Code の「ソース管理」）。
// ファイルを押すと、真ん中に差分（GitDiffView.tsx）を出す。push は、どこへ何を送るかを出して確かめてから
import { useRef, useState } from "preact/hooks";
import type { GitFile, PushPlan } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { MOD } from "../../lib/platform.ts";
import { useStored } from "../../lib/stored.ts";
import { FileIcon } from "../files/FileIcon.tsx";
import { ModelSelect, useJobModel } from "../learn/ModelSelect.tsx";
import { useWorkspace } from "../workspace/context.ts";
import { gitDiffKey } from "./diff-rows.ts";

const MARK: Record<GitFile["status"], [string, string]> = { added: ["A", "新しいファイル"], modified: ["M", "変えた"], deleted: ["D", "消した"], renamed: ["R", "名前を変えた"] };

export function GitPanel({ current }: { /** 開いている差分のタブ（map） */ current: string | null }) {
  const ws = useWorkspace();
  const git = ws.git;
  const [message, setMessage] = useStored<string>(`icv.gitMessage.${ws.id}`, (v) => v ?? "", String);
  /** 今、欄に書いてある文（待っている間に書き足した分を、消さないため） */
  const written = useRef(message);
  written.current = message;
  const [model, setModel] = useJobModel();
  /** 今している操作の名前（している間は、ほかのボタンを押せない） */
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [plan, setPlan] = useState<PushPlan | null>(null);

  const act = async (what: string, fn: () => Promise<string | void>) => {
    if (busy) return;
    setBusy(what);
    setNote(null);
    try {
      const text = await fn();
      if (text) setNote({ ok: true, text });
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message });
    }
    await ws.reloadGit();
    setBusy("");
  };

  if (!git) return <p class="empty sub">読み込み中…</p>;
  if (git.reason) return <p class="empty sub">{git.reason}</p>;

  const staged = git.files.filter((f) => f.staged);
  const work = git.files.filter((f) => !f.staged);
  const blocked = git.conflicts.length > 0 || !!git.operation;
  const canCommit = !busy && !blocked && !!git.branch && git.total.staged > 0 && !!message.trim();
  const commit = () =>
    canCommit &&
    act("コミット", async () => {
      const { sha } = await api.gitCommit(ws.id, message);
      if (written.current === message) setMessage("");
      return `コミットしました（${sha}）`;
    });
  const move = (stage: boolean, paths?: string[]) => act(stage ? "ステージ" : "外す", () => (stage ? api.gitStage : api.gitUnstage)(ws.id, paths ? { paths } : { all: true }).then(() => {}));
  const draft = () => {
    if (message.trim() && !confirm("書いてあるメッセージを、案で置き換えます。よいですか？")) return;
    act("文案", async () => {
      const text = await api.gitMessage(ws.id, model);
      if (written.current !== message) return `待っている間に書いた文があるので、案は入れていません。案:\n${text}`;
      setMessage(text);
    });
  };

  const list = (title: string, files: GitFile[], total: number, stage: boolean) => (
    <section class="git-sec">
      <div class="git-sec-head">
        <b>{title}</b> <small class="sub">{total}</small>
        <span class="spacer" />
        {total > 0 && (
          <button class="link" disabled={!!busy} onClick={() => move(stage)} title={stage ? "全部をステージに入れる（.env などの秘匿ファイルは除く）" : "全部をステージから外す（ファイルの中身は変わらない）"}>
            {stage ? "＋ 全部" : "− 全部"}
          </button>
        )}
      </div>
      {!total && <p class="sub git-none">{stage ? "変更はありません" : "＋ を押したファイルが、ここに入ります"}</p>}
      <ul class="chg-list">
        {files.map((f) => {
          const slash = f.path.lastIndexOf("/");
          const key = gitDiffKey(f.path, f.staged);
          return (
            <li key={f.path} class={`git-file ${current === key ? "current" : ""}`}>
              <button class="git-open" onClick={() => ws.openMap(key)} title={`${f.oldPath ? `${f.oldPath} → ` : ""}${f.path}（押すと差分）`}>
                <span class={`chg-mark ${f.status}`} title={f.untracked ? "新しいファイル（まだ git で管理していない）" : MARK[f.status][1]}>
                  {f.untracked ? "U" : MARK[f.status][0]}
                </span>
                <FileIcon path={f.path} />
                <span class="chg-name">
                  {f.path.slice(slash + 1)}
                  <small> {f.path.slice(0, slash + 1)}</small>
                </span>
                {f.secret && (
                  <small class="git-secret" title="秘匿ファイルのようです。コミットしてよいか確かめてください">
                    秘匿
                  </small>
                )}
                {f.added !== undefined && (
                  <small class="chg-num">
                    <span class="plus">+{f.added}</span> <span class="minus">−{f.removed}</span>
                  </small>
                )}
              </button>
              <button
                class="icon-btn"
                disabled={!!busy}
                title={stage ? "ステージに入れる" : "ステージから外す"}
                aria-label={`${f.path} を${stage ? "ステージに入れる" : "ステージから外す"}`}
                onClick={() => {
                  if (stage && f.secret && !confirm(`${f.path} は秘匿ファイルのようです。ステージに入れますか？`)) return;
                  move(stage, [f.path]);
                }}
              >
                {stage ? "＋" : "−"}
              </button>
            </li>
          );
        })}
      </ul>
      {total > files.length && <p class="sub git-none">ほか {total - files.length} 個（「全部」には入る）</p>}
    </section>
  );

  return (
    <div class="git-panel">
      <div class="git-branch">
        <b title={git.upstream ? `上流: ${git.upstream}` : "上流のブランチは、まだ無い"}>{git.branch ?? "ブランチの外"}</b>
        {git.upstream && (
          <small class="sub" title={`${git.upstream} と比べて、手元だけにある ↑ と、向こうだけにある ↓ の数。↓ は「最新を調べる」を押したときのもの`}>
            ↑{git.ahead} ↓{git.behind}
          </small>
        )}
        <span class="spacer" />
        <button class="icon-btn" disabled={!!busy} title="最新を調べる（git fetch。作業中のファイルは変わらない）" aria-label="最新を調べる" onClick={() => act("調べています", () => api.gitFetch(ws.id).then(() => "最新を調べました"))}>
          ↻
        </button>
        <button disabled={!!busy || blocked || !git.upstream} title={git.upstream ? `${git.upstream} の新しいコミットを取り込む（そのまま進められるときだけ）` : "取ってくる元のブランチがありません"} onClick={() => act("pull", () => api.gitPull(ws.id).then((r) => (r.count ? `${r.count} 個のコミットを取り込みました` : "最新です")))}>
          pull
        </button>
        <button disabled={!!busy || !git.canPush} title={git.canPush ? "送る前に、行き先とコミットを確かめる" : "送るコミットはありません"} onClick={() => act("push の準備", async () => setPlan(await api.gitPushPlan(ws.id)))}>
          push
        </button>
      </div>
      {plan && (
        <div class="git-plan" role="dialog" aria-label="push の確認">
          <p>
            <b>{plan.branch}</b> のコミット <b>{plan.count} 個</b>を、<b>{plan.remote}/{plan.branch}</b> に送ります。
            {plan.fresh && <small class="sub">（送り先に新しくブランチを作ります）</small>}
          </p>
          {plan.shared && <p class="warn">みんなで使うブランチです。直接送ってよいか確かめてください。</p>}
          <ul>
            {plan.commits.map((c) => (
              <li key={c.sha}>
                <code>{c.sha.slice(0, 7)}</code> {c.subject}
              </li>
            ))}
          </ul>
          {plan.count > plan.commits.length && <p class="sub">ほか {plan.count - plan.commits.length} 個</p>}
          <div class="git-row">
            <button class="primary" disabled={!!busy} onClick={() => act("push", async () => (setPlan(null), await api.gitPush(ws.id, plan), `${plan.remote}/${plan.branch} に送りました`))}>
              push する
            </button>
            <button onClick={() => setPlan(null)}>やめる</button>
          </div>
        </div>
      )}
      {blocked && (
        <p class="warn git-msg">
          {git.operation ? `${git.operation} の途中です。` : ""}
          {git.conflicts.length ? `衝突しているファイル: ${git.conflicts.join("、")}。` : ""}ターミナルで終わらせてください。
        </p>
      )}
      <div class="git-commit">
        <textarea
          rows={3}
          value={message}
          placeholder={`コミットメッセージ（${MOD}Enter でコミット）`}
          onInput={(e) => setMessage(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.isComposing) e.preventDefault(), commit();
          }}
        />
        <div class="git-row">
          <button class="primary" disabled={!canCommit} onClick={commit} title={!git.branch ? "ブランチに居ないので、コミットできません" : !git.total.staged ? "先に、ファイルをステージに入れてください" : "ステージ済みの変更だけをコミットする"}>
            コミット{git.total.staged ? `（${git.total.staged}）` : ""}
          </button>
          <button disabled={!!busy || !git.total.staged} onClick={draft} title="ステージ済みの差分から、Claude がメッセージの案を書く（使用量を使う）">
            Claude に文案
          </button>
          <ModelSelect value={model} onChange={setModel} />
        </div>
      </div>
      {busy && <p class="sub git-msg">{busy === "文案" ? "Claude が書いています…" : `${busy}…`}</p>}
      {note && <p class={`git-msg ${note.ok ? "ok" : "error"}`}>{note.text}</p>}
      <div class="git-lists">
        {list("ステージ済み", staged, git.total.staged, false)}
        {list("変更", work, git.total.work, true)}
      </div>
    </div>
  );
}
