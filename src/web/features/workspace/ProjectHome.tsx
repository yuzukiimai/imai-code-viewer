// ファイルを開いていないときの画面。フォルダ全体への質問・コードツアー・用語集・前提知識・文法の早見表・組み込みとライブラリの関数・まとめて日本語化・設定（profile.json）を、上の切り替えで出す。
import { focusCard } from "../../lib/focus-card.ts";
import { useEffect } from "preact/hooks";
import { useStored } from "../../lib/stored.ts";
import { api } from "../../api/client.ts";
import { ApiSection } from "../learn/ApiSection.tsx";
import { GlossarySection } from "../learn/GlossarySection.tsx";
import { HOME_SECTION_EVENT } from "../learn/JaBatchButton.tsx";
import { JaBatchSection } from "../learn/JaBatchSection.tsx";
import { ProfileSection } from "../projects/ProfileSection.tsx";
import { PrimerSection } from "../learn/PrimerSection.tsx";
import { TourSection } from "../learn/TourSection.tsx";
import { CheatSheet } from "../syntax/CheatSheet.tsx";
import { QuestionForm } from "../threads/QuestionForm.tsx";
import { ThreadView } from "../threads/ThreadView.tsx";
import { useWorkspace } from "./context.ts";

type Section = "ask" | "tours" | "glossary" | "primer" | "syntax" | "apis" | "jaBatch" | "profile";
const SECTIONS: Record<Section, string> = { ask: "全体への質問", tours: "コードツアー", glossary: "用語集", primer: "前提知識", syntax: "文法の早見表", apis: "組み込み・ライブラリの関数", jaBatch: "まとめて日本語化", profile: "設定（profile.json）" };
const KEY = "icv.homeSection";

export function ProjectHome() {
  const ws = useWorkspace();
  const [section, setSection] = useStored<Section>(KEY, (v) => (v === "tours" || v === "glossary" || v === "primer" || v === "syntax" || v === "apis" || v === "jaBatch" || v === "profile" ? v : "ask"));
  // コードのホバーの「早見表で見る」から来たら、早見表に切り替える
  useEffect(() => {
    if (ws.cheatFocus) setSection("syntax");
  }, [ws.cheatFocus]);
  // 上の帯のボタン（自動で日本語化）から来たら、そこに切り替える
  useEffect(() => {
    const on = (e: Event) => setSection((e as CustomEvent<Section>).detail);
    window.addEventListener(HOME_SECTION_EVENT, on);
    return () => window.removeEventListener(HOME_SECTION_EVENT, on);
  }, []);
  // 説明の中の言葉のリンクから来たら、前提知識・用語集に切り替える
  useEffect(() => {
    if (ws.termFocus) setSection(ws.termFocus.kind === "primer" ? "primer" : "glossary");
  }, [ws.termFocus]);
  // 段落などへの質問（sec）は、その段落の下に出す（PageQuestions）
  const threads = ws.threads.filter((t) => !t.path && (!t.page || t.page === "home") && !t.sec);
  // ツアー・用語集・早見表の項目への質問は、その画面の下にも出す
  const pageThreads = threads.filter((t) => t.page === "home");
  return (
    <div class="home" data-pq-page="home" data-pq-ref={section}>
      <h2>{ws.project?.name ?? ""}</h2>
      {/* 切り替えの帯は、下に読み進めても上に残す（設計の目次と同じ） */}
      <div class="home-tabs-bar">
      <div class="segmented inline home-tabs" role="group" aria-label="出すもの">
        {(Object.keys(SECTIONS) as Section[]).map((s) => (
          <button key={s} aria-pressed={section === s} onClick={() => setSection(s)}>
            {SECTIONS[s]}
            {s === "tours" && ws.tours.length > 0 && <small> {ws.tours.length}</small>}
            {s === "glossary" && ws.glossary.entries.length > 0 && <small> {ws.glossary.entries.length}</small>}
          </button>
        ))}
      </div>
      </div>
      {section === "ask" && (
        <>
          <h3>リポジトリ全体に質問する</h3>
          <p class="sub">「このプロジェクトは何をしている？」「この機能はどこで処理している？」のように、特定のファイルに限らない質問ができます。</p>
          <QuestionForm
            models={ws.models}
            draftKey="ask-repo"
            placeholder="例: SSE って何？このリポジトリのどこで使っている？"
            onSubmit={async (q, p) => {
              focusCard((await api.ask(ws.id, { question: q, model: p.model, length: p.length })).id);
            }}
          />
          {[...threads].reverse().map((t) => (
            <ThreadView key={t.id} thread={t} />
          ))}
          {/* 使い方の説明 */}
          <div class="how">
            ファイルの行に質問するときは、左からファイルを開き、行番号の左に出る <b>+</b> を押します（Shift+クリックで範囲）。上のツアー・用語集・早見表などの本文も、マウスを置くと左に出る <b>+</b> か、文字を選ぶと出る「選んだところに質問」で質問できます。タブを右クリックすると、左右に分割して見比べられます。
          </div>
        </>
      )}
      {section === "tours" && <TourSection />}
      {section === "glossary" && <GlossarySection focus={ws.termFocus?.kind === "glossary" ? ws.termFocus.id : null} />}
      {section === "primer" && <PrimerSection focus={ws.termFocus?.kind === "primer" ? ws.termFocus.id : null} />}
      {section === "syntax" && <CheatSheet focus={ws.cheatFocus} />}
      {section === "apis" && <ApiSection />}
      {section === "jaBatch" && <JaBatchSection />}
      {section === "profile" && <ProfileSection />}
      {section !== "ask" && section !== "jaBatch" && section !== "profile" && pageThreads.length > 0 && (
        <div class="home-page-threads">
          <h4>この画面への質問</h4>
          {[...pageThreads].reverse().map((t) => (
            <ThreadView key={t.id} thread={t} />
          ))}
        </div>
      )}
    </div>
  );
}
