// 1 つの質問のスレッド。質問と回答を並べ、返信・解決・削除ができる。
// 解決済みのものは GitHub の PR コメントのように 1 行にたたむ。
import { AnchorNote } from "../annotations/AnchorNote.tsx";
import { useEffect, useRef, useState } from "preact/hooks";
import { useFolded } from "../../lib/folded.ts";
import type { Thread } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { markdownToHtml } from "../../lib/markdown/render.ts";
import { useRichContent } from "../markdown/useRichContent.ts";
import { useWorkspace } from "../workspace/context.ts";
import { ConfirmButton } from "../../components/ConfirmButton.tsx";
import { QuestionForm } from "./QuestionForm.tsx";
import { reviewQuestionPlace } from "../changes/review-place.ts";

export function threadPlace(t: Thread): string {
  const rp = reviewQuestionPlace(t);
  if (rp !== null) return rp;
  if (t.page) return `${t.page === "home" ? "全体への質問" : t.page === "map" ? `地図（${t.ref === "overview" ? "設計" : (t.ref ?? "")}）` : "変更"}${t.secLabel ? `・${t.secLabel}` : ""}`;
  if (!t.path) return "フォルダ全体";
  if (t.pdfPage) return `${t.path}（p.${t.pdfPage}）`;
  if (!t.startLine) return `${t.path}（ファイル全体）`;
  return `${t.path}:${t.startLine}${t.endLine !== t.startLine ? `-${t.endLine}` : ""}`;
}

/** カードの見出し（12〜15行目・ファイル全体・リポジトリ全体・「段落」・このブランチ・MR の変更） */
export function threadHead(t: Thread): string {
  if (t.page) {
    if (t.secLabel) return `「${t.secLabel}」`;
    if (t.page === "map") return t.ref && t.ref !== "overview" ? `地図（${t.ref}）` : "設計";
    return t.page === "changes" ? "このブランチ・MR の変更" : "リポジトリ全体";
  }
  if (!t.path) return "リポジトリ全体";
  if (t.pdfPage) return `${t.pdfPage} ページ目`;
  if (!t.startLine) return "ファイル全体";
  return t.endLine && t.endLine !== t.startLine ? `${t.startLine}〜${t.endLine}行目` : `${t.startLine}行目`;
}

/** head: 見出しの文を変えるとき（指摘の下など、置いた所で場所が分かるとき） */
export function ThreadView({ thread: t, showPlace, head: headText }: { thread: Thread; showPlace?: boolean; head?: string }) {
  const place = headText ?? (showPlace ? threadPlace(t) : threadHead(t));
  const ws = useWorkspace();
  const [open, setOpen] = useState(false);
  // 解決済みにしないで畳む（解決済みの札は、今まで通り open で開く）
  const [folded, setFolded] = useFolded(t.id);
  const live = ws.live[t.id];
  const bodyRef = useRef<HTMLDivElement>(null);
  // 回答の中のパスは、フォルダのルートからのものとして読む
  const md = (s: string) =>
    markdownToHtml(s, { dir: "", isFile: (p) => ws.fileSet.has(p), isDir: (p) => ws.dirSet.has(p), imageUrl: (p) => api.rawUrl(ws.id, p) });
  const onClick = useRichContent(bodyRef, [t.messages.length, live?.text, open], { terms: true });
  const pendingModel = ws.models.find((m) => m.id === (t.model ?? ""))?.label;

  const del = <ConfirmButton label="スレッドを削除" onConfirm={() => api.removeThread(ws.id, t.id)} />;
  // 解決済み: ふだんは 1 行にたたむ。見出しを押すと開く・たたむ（解決済みのまま）。たたんでいても、未解決に戻す・削除はできる
  if (t.resolved) {
    const first = t.messages.find((m) => m.role === "user")?.text ?? "";
    const head = (
      <div class="thread-head">
        <button type="button" class="rstoggle" onClick={() => setOpen(!open)} title={open ? "たたむ" : "開いて中身を見る"}>
          {open ? "▾" : "▸"} <b class="ok">✓ 解決済み</b> <span>{place}</span>
          {!open && <span class="sub"> · {first.slice(0, 80)}</span>}
        </button>
        <span class="spacer" />
        <button class="link" onClick={() => api.resolve(ws.id, t.id, false)} title="未解決に戻して、開いたままにする">
          未解決に戻す
        </button>
        {del}
      </div>
    );
    if (!open)
      return (
        <div class="thread resolved collapsed" data-card={t.id}>
          {head}
        </div>
      );
    return (
      <div class="thread resolved" data-card={t.id} ref={bodyRef} onClick={onClick}>
        {head}
        <AnchorNote x={t} kind="質問" />
        <Messages t={t} md={md} />
      </div>
    );
  }

  const resolveBtn = t.status !== "pending" && (
    <button class="link" onClick={() => api.resolve(ws.id, t.id, true)} title="解決したらたたむ（GitHub のプルリクのコメントと同じ）">
      ✓ 解決済みにする
    </button>
  );
  if (folded) {
    const first = t.messages.find((m) => m.role === "user")?.text ?? "";
    return (
      <div class="thread collapsed" data-card={t.id}>
        <div class="thread-head">
          <button type="button" class="rstoggle" onClick={() => setFolded(false)} title="開いて中身を見る">
            ▸ <span>{place}</span>
            {t.status === "pending" && <span class="sub">（回答を待っています）</span>}
            <span class="sub"> · {first.slice(0, 80)}</span>
          </button>
          <span class="spacer" />
          {resolveBtn}
          {del}
        </div>
      </div>
    );
  }

  return (
    <div class={`thread ${t.resolved ? "resolved" : ""}`} data-card={t.id} ref={bodyRef} onClick={onClick}>
      <div class="thread-head">
        <button type="button" class="rstoggle fold" onClick={() => setFolded(true)} title="たたむ（解決済みにはしない）">
          ▾
        </button>
        {showPlace ? (
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault();
              if (t.path) ws.openFile(t.path, t.startLine ? { start: t.startLine, end: t.endLine ?? t.startLine } : null);
            }}
          >
            <code>{threadPlace(t)}</code>
          </a>
        ) : (
          <span class="thead-label">{place}</span>
        )}
        <span class="spacer" />
        {resolveBtn}
        {del}
      </div>
      <AnchorNote x={t} kind="質問" />

      <Messages t={t} md={md} />
      {t.status === "pending" && (
        <div class="msg claude pending">
          <div class="msg-meta">
            Claude{pendingModel ? ` · ${pendingModel}` : ""}
          </div>
          {live?.text && <div class="md" dangerouslySetInnerHTML={{ __html: md(live.text) }} />}
          <div class="sub wait">
            {live?.activity || (live?.text ? "書いています" : "考えています")}…（<Elapsed since={t.startedAt} />秒）
          </div>
        </div>
      )}
      {t.status === "error" && <p class="error">{t.error}</p>}

      {t.status !== "pending" && (
        <QuestionForm
          draftKey={`reply:${t.id}`}
          models={ws.models}
          placeholder="返信して深掘りする（例: ○○ってどういう意味？）"
          submitLabel="返信"
          onSubmit={async (q, p) => {
            await api.reply(ws.id, t.id, { question: q, model: p.model, length: p.length });
          }}
        />
      )}
    </div>
  );
}

/** 質問と回答。質問の上に「あなた」と削除（1 問だけなら、スレッドごと消えると確かめる） */
function Messages({ t, md }: { t: Thread; md: (s: string) => string }) {
  const ws = useWorkspace();
  const only = t.messages.filter((m) => m.role === "user").length === 1;
  return (
    <>
      {t.messages.map((m, i) =>
        m.role === "user" ? (
          <div class="msg user" key={i}>
            <div class="msg-meta">
              あなた
              {t.status !== "pending" && (
                <ConfirmButton
                  label="削除"
                  confirmLabel={only ? "スレッドごと消えます。本当に削除する" : "質問と回答を削除する"}
                  onConfirm={() => api.removeMessage(ws.id, t.id, i)}
                />
              )}
            </div>
            <div class="msg-text">{m.text}</div>
          </div>
        ) : (
          <div class="msg claude" key={i}>
            <div class="msg-meta">
              Claude{m.model ? ` · ${m.model}` : ""}
              {m.length ? ` · ${m.length}` : ""}
            </div>
            <div class="md" dangerouslySetInnerHTML={{ __html: md(m.text) }} />
          </div>
        ),
      )}
    </>
  );
}

/** 回答を待ち始めてからの秒数。1 秒ごとに進める */
function Elapsed({ since }: { since?: string }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  return <>{since ? Math.max(0, Math.round((Date.now() - Date.parse(since)) / 1000)) : 0}</>;
}
