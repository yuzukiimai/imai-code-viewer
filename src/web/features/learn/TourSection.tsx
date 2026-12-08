// コードツアーの一覧と、作る欄。テーマを書くと Claude がコードを読み、流れの順にステップを選ぶ。
// 「再生」で、右下の案内（TourPlayer）を出し、ステップのコードへ順に移る。
// profile.json に書いたツアー（server/learn/profile-tours.ts）も並べる。これは画面からは消せない。
import { AskAbout } from "../threads/AskAbout.tsx";
import { useEffect, useState } from "preact/hooks";
import { api } from "../../api/client.ts";
import { ConfirmButton } from "../../components/ConfirmButton.tsx";
import { useWorkspace } from "../workspace/context.ts";
import { ModelSelect, useJobModel } from "./ModelSelect.tsx";

export function TourSection() {
  const ws = useWorkspace();
  const [topic, setTopic] = useState("");
  const [model, setModel] = useJobModel();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  /** テーマの例（profile.json の tourIdeas。押すと欄に入る） */
  const [ideas, setIdeas] = useState<string[]>([]);
  useEffect(() => {
    api.tourIdeas(ws.id).then(setIdeas).catch(() => {});
  }, [ws.id]);

  const submit = async () => {
    if (!topic.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await api.startTour(ws.id, topic.trim(), model);
      setTopic("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section class="learn-section">
      <p class="sub">処理の流れに沿って、ファイルをまたいで順に案内します。知りたい流れをテーマに書くと、Claude がコードを読んで作ります。</p>
      <form
        class="learn-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <textarea class="tour-topic" rows={2} value={topic} maxLength={300} placeholder="どんな流れを知りたいか（例: 画面からの質問が回答になるまで）" onInput={(e) => setTopic(e.currentTarget.value)} />
        {ideas.length > 0 && (
          <div class="chips">
            {ideas.map((x) => (
              <button type="button" class="chip" key={x} onClick={() => setTopic(x)}>
                {x}
              </button>
            ))}
          </div>
        )}
        <div class="learn-form-bar">
          <small class="sub">Claude がコードを読んで、5〜10 ステップのツアーを作ります（数分かかります）</small>
          <ModelSelect value={model} onChange={setModel} />
          <button type="submit" class="primary" disabled={busy || !topic.trim()}>
            ツアーを作る
          </button>
        </div>
      </form>
      {error && <p class="error">{error}</p>}
      {ws.tours.length === 0 && <p class="sub">まだツアーはありません。</p>}
      {[...ws.tours].reverse().map((t) => (
        <div class="tour-card" key={t.id}>
          <div class="tour-card-head">
            <strong>{t.title ?? t.topic}</strong>
            {t.status === "done" && (
              <small class="sub">
                {t.steps?.length ?? 0} 手順{t.model ? `・${t.model}` : ""}
              </small>
            )}
            <span class="spacer" />
            {t.status === "done" && (
              <button class="primary" onClick={() => ws.playTour({ id: t.id, step: 0 })}>
                ▶ 再生
              </button>
            )}
            {t.source === "profile" ? (
              <small class="sub" title="profile.json の tours に書いたツアー。消すときは profile.json から消す">
                profile.json
              </small>
            ) : (
              <ConfirmButton label="消す" onConfirm={() => api.removeTour(ws.id, t.id).catch((e) => setError(e.message))} />
            )}
          </div>
          {t.title && t.title !== t.topic && <small class="sub">{t.source === "profile" ? "" : "テーマ: "}{t.topic}</small>}
          {t.status === "pending" && (
            <p class="sub">
              <span class="spinner" /> コードを読んでツアーを作っています（{t.model}）。数分かかることがあります
            </p>
          )}
          {t.status === "error" && <p class="error">作れませんでした: {t.error}</p>}
          {t.status === "done" && (
            <>
              {t.overview && <p class="tour-overview">{t.overview}</p>}
              <ol class="tour-steps">
                {t.steps?.map((s, i) => (
                  <li key={i}>
                    <a href="#" onClick={(e) => (e.preventDefault(), ws.playTour({ id: t.id, step: i }))}>
                      {s.title}
                    </a>{" "}
                    <code class="sub">
                      {s.path}:{s.startLine}
                      {s.endLine !== s.startLine ? `-${s.endLine}` : ""}
                    </code>{" "}
                    <AskAbout
                      page="home"
                      label={`ツアー「${t.title ?? t.topic}」の手順 ${i + 1}「${s.title}」`}
                      text={`${s.title}（${s.path}:${s.startLine}-${s.endLine}）\n${s.explanation}`}
                    />
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      ))}
    </section>
  );
}
