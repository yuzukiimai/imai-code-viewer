// 用語集。プロファイルに書いた言葉・Claude が集めた言葉・手で足した言葉をまとめて出す。
// 「コードから集める」で、まだ無い用語を Claude に集めさせる。
// 「直す」でその場で直せる（Claude が集めた用語を直すと、手で足したものになる）。「質問」で、その用語について Claude に聞ける。
import { useEffect, useMemo, useState } from "preact/hooks";
import type { GlossaryEntry } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { ConfirmButton } from "../../components/ConfirmButton.tsx";
import { AskAbout } from "../threads/AskAbout.tsx";
import { useWorkspace } from "../workspace/context.ts";
import { ModelSelect, useJobModel } from "./ModelSelect.tsx";

const SOURCE: Record<GlossaryEntry["source"], string> = { auto: "自動", manual: "手で足した", profile: "プロファイル" };

type Form = { term: string; aliases: string; desc: string };
const toBody = (f: Form) => ({ term: f.term, desc: f.desc, aliases: f.aliases.split(/[,、]/).map((s) => s.trim()).filter(Boolean) });

function EntryForm({ initial, submitLabel, onSubmit, onCancel }: { initial: Form; submitLabel: string; onSubmit: (f: Form) => Promise<void>; onCancel?: () => void }) {
  const [form, setForm] = useState(initial);
  const [error, setError] = useState("");
  return (
    <form
      class="qform"
      onSubmit={(e) => {
        e.preventDefault();
        setError("");
        onSubmit(form)
          .then(() => setForm({ term: "", aliases: "", desc: "" }))
          .catch((x) => setError((x as Error).message));
      }}
    >
      <input value={form.term} placeholder="用語" onInput={(e) => setForm({ ...form, term: e.currentTarget.value })} />
      <input value={form.aliases} placeholder="別名（コードでの名前など。カンマで区切る）" onInput={(e) => setForm({ ...form, aliases: e.currentTarget.value })} />
      <textarea value={form.desc} rows={2} placeholder="説明" onInput={(e) => setForm({ ...form, desc: e.currentTarget.value })} />
      {error && <p class="error">{error}</p>}
      <div class="qform-bar">
        <span class="spacer" />
        {onCancel && (
          <button type="button" class="link" onClick={onCancel}>
            やめる
          </button>
        )}
        <button type="submit" class="primary" disabled={!form.term.trim() || !form.desc.trim()}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

function GlossaryItem({ g, onError }: { g: GlossaryEntry; onError: (m: string) => void }) {
  const ws = useWorkspace();
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <div class="glossary-item">
        <EntryForm
          initial={{ term: g.term, aliases: g.aliases.join(", "), desc: g.desc }}
          submitLabel="直す"
          onCancel={() => setEditing(false)}
          onSubmit={async (f) => {
            await api.updateGlossary(ws.id, g.id, toBody(f));
            setEditing(false);
          }}
        />
      </div>
    );
  }
  return (
    <div class="glossary-item" data-gid={g.id}>
      <dt>
        {g.term}
        {g.aliases.length > 0 && <small class="sub"> {g.aliases.join(" / ")}</small>}
        <span class="spacer" />
        <small class={`badge src-${g.source}`}>{SOURCE[g.source]}</small>
        {g.source !== "profile" && (
          <>
            <button class="link" onClick={() => setEditing(true)} title={g.source === "auto" ? "直すと「手で足した」になり、集め直しても変わらない" : ""}>
              直す
            </button>
            <ConfirmButton label="消す" onConfirm={() => api.removeGlossary(ws.id, g.id).catch((e) => onError(e.message))} />
          </>
        )}
      </dt>
      <dd>
        {g.desc}
        <AskAbout page="home" label={`用語「${g.term}」`} text={`${g.term}${g.aliases.length ? `（${g.aliases.join("・")}）` : ""}: ${g.desc}`} />
      </dd>
    </div>
  );
}

export function GlossarySection({ focus = null }: { focus?: string | null }) {
  const ws = useWorkspace();
  // 説明の中の言葉のリンクから来たら、その用語へ移って光らせる
  useEffect(() => {
    if (!focus) return;
    setFilter("");
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`.glossary-item[data-gid="${CSS.escape(focus)}"]`);
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      el?.animate?.([{ boxShadow: "0 0 0 3px var(--cyan)" }, { boxShadow: "none" }], 1600);
    });
  }, [focus]);
  const { entries, job } = ws.glossary;
  const [model, setModel] = useJobModel();
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    if (!f) return entries;
    return entries.filter((g) => [g.term, g.desc, ...g.aliases].some((s) => s.toLowerCase().includes(f)));
  }, [entries, filter]);

  return (
    <section class="learn-section">
      <p class="sub">コードやコメントに出てくる言葉にマウスを置くと、ここの説明が出ます</p>
      <div class="learn-form">
        <input value={filter} placeholder={`用語を絞り込む（${entries.length} 語）`} onInput={(e) => setFilter(e.currentTarget.value)} />
        <ModelSelect value={model} onChange={setModel} />
        <button
          disabled={job?.status === "pending"}
          title="コードや文書を読んで、まだ無い用語を集める"
          onClick={() => api.generateGlossary(ws.id, model).catch((e) => setError(e.message))}
        >
          コードから集める
        </button>
      </div>
      {job?.status === "pending" && (
        <p class="sub">
          <span class="spinner" /> コードと文書を読んで、用語を集めています。数分かかることがあります
        </p>
      )}
      {job?.status === "done" && <p class="sub">{job.added} 語を足しました。</p>}
      {job?.status === "error" && <p class="error">集められませんでした: {job.error}</p>}
      {error && <p class="error">{error}</p>}

      <details class="glossary-add">
        <summary>用語を手で足す</summary>
        <EntryForm initial={{ term: "", aliases: "", desc: "" }} submitLabel="足す" onSubmit={async (f) => void (await api.addGlossary(ws.id, toBody(f)))} />
      </details>

      {entries.length === 0 && <p class="sub">まだ用語はありません。「コードから集める」か、手で足してください。</p>}
      <dl class="glossary">
        {shown.map((g) => (
          <GlossaryItem key={g.id} g={g} onError={setError} />
        ))}
      </dl>
    </section>
  );
}
