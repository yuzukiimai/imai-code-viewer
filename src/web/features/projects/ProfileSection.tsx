// プロジェクトの設定（profile.json）の画面。今の設定の項目と、Claude に作らせた下書き。
// 下書きは項目ごとに、確かめた結果（正規表現が合うか・パスがあるか）と、今の設定と並べた中身を出す。選んだ項目だけを profile.json に入れる。
// 作り方・確かめ方は server/projects/profile-draft-service.ts
import { useEffect, useState } from "preact/hooks";
import type { ProfileCheck, ProfileDraftState, ProfilePreview } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { ModelSelect, useJobModel } from "../learn/ModelSelect.tsx";
import { useWorkspace } from "../workspace/context.ts";

const LABELS: Record<string, string> = {
  description: "プロジェクトの説明",
  promptAppend: "Claude への指示に足す文",
  glossary: "業務の言葉（用語集）",
  languageServers: "言語サーバー",
  host: "PR・MR のホスト",
  packages: "まとまり（パスを短く見せる）",
  importAliases: "import の別名",
  layers: "置き場所（層）",
  fileRules: "ファイルの名前の説明",
  testPairs: "テストの対",
  assembly: "組み立て役",
  features: "機能の分け方",
  entries: "入口",
  readers: "URL・テーブル・画面の読み方",
  signals: "データの流れ",
  docs: "関係する文書の決まり",
  map: "全体の地図",
  tours: "ツアー",
  tourIdeas: "ツアーのテーマの例",
  primer: "前提知識",
};
const label = (k: string) => LABELS[k] ?? k;

/** 項目の大きさ（配列なら数、文なら字数） */
function size(v: unknown): string {
  if (Array.isArray(v)) return `${v.length} 個`;
  if (typeof v === "string") return `${v.length} 字`;
  if (v && typeof v === "object") return `${Object.keys(v).length} 項目`;
  return "";
}

const json = (v: unknown) => JSON.stringify(v, null, 2);

export function ProfileSection() {
  const ws = useWorkspace();
  const [st, setSt] = useState<ProfileDraftState | null>(null);
  const [model, setModel] = useJobModel();
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useEffect(() => {
    api.profileDraft(ws.id).then(setSt).catch((e: Error) => setError(e.message));
  }, [ws.id, ws.profileDraftVersion]);
  const job = st?.job;
  const draft = job?.status === "done" ? job.draft ?? {} : null;
  // 下書きが届いたら、今の設定に無い項目と、確かめて誤りの無い項目を選んでおく
  const draftAt = job?.at;
  useEffect(() => {
    if (!draft || !st) return;
    const bad = new Set((job?.checks ?? []).filter((c) => c.level === "error").map((c) => c.key));
    setPicked(new Set(Object.keys(draft).filter((k) => !(k in st.current) && !bad.has(k))));
  }, [draftAt]);
  if (!st) return error ? <p class="error">{error}</p> : <p class="sub">読み込み中…</p>;
  const keys = Object.keys(st.current);
  const toggle = (k: string) => setPicked((s) => (s.has(k) ? (s.delete(k), new Set(s)) : new Set(s.add(k))));
  const apply = () =>
    api
      .applyProfileDraft(ws.id, [...picked])
      // 層・機能などを画面が覚えているので、読み直す
      .then(() => location.reload())
      .catch((e: Error) => setError(e.message));
  return (
    <section class="learn-section profile-sec">
      <p class="sub">
        profile.json は、このプロジェクト固有のこと（フォルダの役目・機能の分け方・入口・業務の言葉など）を、このアプリに教える設定です。見ているフォルダには置かず、次の場所に置きます（手で書き換えると、すぐ効きます）。
      </p>
      <p class="mono profile-path">{st.path}</p>
      <h4>今の設定</h4>
      {keys.length ? (
        <ul class="profile-keys">
          {keys.map((k) => (
            <li key={k}>
              {label(k)} <small class="sub mono">{k}</small> <small class="sub">{size(st.current[k])}</small>
            </li>
          ))}
        </ul>
      ) : (
        <p class="sub">まだありません。無くても動きます（フォルダの形から、できるだけ探します）。</p>
      )}
      <h4>Claude に下書きを作らせる</h4>
      <p class="sub">
        README・文書・コードを読ませて、置き場所（層）・機能の分け方・入口・データの流れ・業務の言葉などの下書きを作らせます。地図の章・ツアー・前提知識は作りません。届いた下書きは、正規表現が合うかなどを確かめてから出します。選んだ項目だけが profile.json に入ります（前のものは profile.prev.json に残します）。
      </p>
      <div class="learn-form">
        <ModelSelect value={model} onChange={setModel} />
        <button disabled={job?.status === "pending"} onClick={() => (setError(""), api.startProfileDraft(ws.id, model).then(setSt).catch((e: Error) => setError(e.message)))}>
          {draft ? "下書きを作り直す" : "下書きを作る"}（Claude）
        </button>
      </div>
      {job?.status === "pending" && (
        <p class="sub">
          <span class="spinner" /> リポジトリを読んで、下書きを作っています。数分かかることがあります
        </p>
      )}
      {job?.status === "error" && <p class="error">下書きを作れませんでした: {job.error}</p>}
      {error && <p class="error">{error}</p>}
      {draft && (
        <>
          {job?.preview && <Preview p={job.preview} />}
          {Object.keys(draft).map((k) => (
            <DraftItem key={k} k={k} value={draft[k]} current={st.current[k]} checks={(job?.checks ?? []).filter((c) => c.key === k)} on={picked.has(k)} toggle={() => toggle(k)} />
          ))}
          <div class="hbtns">
            <button class="primary" disabled={!picked.size} onClick={apply}>
              選んだ {picked.size} 項目を profile.json に入れる
            </button>
            <button onClick={() => api.dismissProfileDraft(ws.id).then(setSt).catch((e: Error) => setError(e.message))}>下書きを捨てる</button>
          </div>
        </>
      )}
    </section>
  );
}

/** 下書きを全部入れたら、どうなるか */
function Preview({ p }: { p: ProfilePreview }) {
  return (
    <div class="profile-preview">
      <b>下書きを全部入れると</b>
      <ul>
        <li>
          URL {p.routes}・テーブル {p.tables}・画面 {p.screens}・データの流れ {p.signals.count}（送る側と受け取る側の両方があるもの {p.signals.both}）
        </li>
        {p.entries.length > 0 && <li>入口: {p.entries.map((e) => `${e.kindLabel} ${e.count}`).join("・")}</li>}
        {p.features.map((f) => (
          <li key={f.kindLabel}>
            {f.kindLabel} {f.count} 個{f.examples.length > 0 && <small class="sub">（{f.examples.join("、")}{f.count > f.examples.length ? " ほか" : ""}）</small>}
            {f.big.length > 0 && <div class="warn">⚠ ファイルが多すぎる機能: {f.big.join("、")}。within・stop で絞るとよい</div>}
          </li>
        ))}
        <li>
          置き場所（層）の無いコードのファイル: {p.noLayer.count}
          {p.noLayer.count > 0 && <small class="sub mono">（{p.noLayer.examples.join("、")}{p.noLayer.count > p.noLayer.examples.length ? " ほか" : ""}）</small>}
        </li>
      </ul>
    </div>
  );
}

function DraftItem({ k, value, current, checks, on, toggle }: { k: string; value: unknown; current: unknown; checks: ProfileCheck[]; on: boolean; toggle: () => void }) {
  const bad = checks.filter((c) => c.level !== "ok");
  const ok = checks.length - bad.length;
  return (
    <div class="profile-item">
      <label>
        <input type="checkbox" checked={on} onChange={toggle} /> <b>{label(k)}</b> <small class="sub mono">{k}</small> <small class="sub">{size(value)}</small>
        {current !== undefined && <small class="badge">今の設定を置き換える</small>}
      </label>
      {checks.length > 0 && (
        <ul class="profile-checks">
          {ok > 0 && <li class="ok">✓ {ok} 個は確かめて問題なし</li>}
          {bad.map((c, i) => (
            <li key={i} class={c.level}>
              {c.level === "error" ? "✕" : "⚠"} {c.what}: {c.note}
            </li>
          ))}
        </ul>
      )}
      <details>
        <summary class="sub">中身を見る</summary>
        <div class={current !== undefined ? "profile-cmp" : ""}>
          {current !== undefined && (
            <div>
              <b class="lbl">今の設定</b>
              <pre class="mono">{json(current)}</pre>
            </div>
          )}
          <div>
            {current !== undefined && <b class="lbl">下書き</b>}
            <pre class="mono">{json(value)}</pre>
          </div>
        </div>
      </details>
    </div>
  );
}
