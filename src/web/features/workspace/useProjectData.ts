// 1 つのプロジェクトの、画面で使うデータ。ファイルの一覧・質問・回答の途中経過・メモ・読んだ記録・
// 日本語訳のあるファイル・コードツアー・用語集・差分（ブランチ・PR/MR）・PR/MR のコメント。
// サーバーからの知らせ（SSE）を受けて、読み直す。
import { useCallback, useEffect, useMemo, useState } from "preact/hooks";
import { compileLayout, type Layout } from "../../../shared/layout.ts";
import type {
  JaStates,
  ChangeSummary,
  ChangesResult,
  GitStatus,
  GlossaryState,
  PrimerCategory,
  ModelOption,
  Note,
  ProjectInfo,
  Reads,
  ReviewComments,
  ServerEvent,
  Thread,
  Tour,
} from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { useShowIgnored } from "../viewer/preferences.ts";
import { questionsByReview } from "../changes/review-place.ts";
import { openWhileVisible } from "../../lib/visible-sse.ts";

/** .gitignore で外したファイル。set は files と同じもの */
export type Ignored = { files: string[]; set: Set<string>; capped: boolean; busy: boolean; error: string };
const NO_IGNORED: Ignored = { files: [], set: new Set(), capped: false, busy: false, error: "" };

export type Live = { text: string; activity: string };

export function useProjectData(id: string) {
  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [reads, setReads] = useState<Reads>({});
  const [live, setLive] = useState<Record<string, Live>>({});
  const [models, setModels] = useState<ModelOption[]>([]);
  const [tours, setTours] = useState<Tour[]>([]);
  const [glossary, setGlossary] = useState<GlossaryState>({ entries: [] });
  /** 前提知識（本体のものと、このリポジトリの例・profile の primer） */
  const [primer, setPrimer] = useState<PrimerCategory[]>([]);
  const [jaStates, setJaStates] = useState<JaStates>({});
  /** 日本語訳が変わったファイルごとに増やす。開いているファイルの訳の読み直しに使う */
  const [jaTicks, setJaTicks] = useState<Record<string, number>>({});
  /** コードの変換が変わった回数（ファイルごと） */
  const [convertTicks, setConvertTicks] = useState<Record<string, number>>({});
  /** 比べる元からの差分。差分を出さないフォルダなら null */
  const [changes, setChanges] = useState<ChangesResult | null>(null);
  const [changesReady, setChangesReady] = useState(false);
  /** 「Git」タブの、ステージ・ブランチの様子 */
  const [git, setGit] = useState<GitStatus | null>(null);
  /** PR/MR のコメント。PR/MR を取り出したものでなければ null */
  const [review, setReview] = useState<ReviewComments | null>(null);
  /** 指摘ごとの、Claude への質問（指摘の id → 質問） */
  const reviewQuestions = useMemo(() => questionsByReview(threads, review?.threads ?? []), [threads, review]);
  const [reviewBusy, setReviewBusy] = useState(false);
  /** Claude が作った変更のまとめ */
  const [changeSummary, setChangeSummary] = useState<ChangeSummary>({ status: "none" });
  const [error, setError] = useState("");
  /** ファイルが変わるたびに増やす。開いているファイルの読み直しに使う */
  const [filesVersion, setFilesVersion] = useState(0);
  /** 最後に変わったファイル。null は、どれか分からない */
  const [lastChanged, setLastChanged] = useState<{ paths: string[] | null }>({ paths: [] });
  /** まとめて日本語化の様子が変わるたびに増える（JaBatchSection が読み直す） */
  const [jaBatchVersion, setJaBatchVersion] = useState(0);
  /** 地図の説明の直し（反映・直し案）が変わるたびに増える（設計のページが読み直す） */
  const [mapFixVersion, setMapFixVersion] = useState(0);
  /** profile.json の下書き（Claude）の様子が変わるたびに増える */
  const [profileDraftVersion, setProfileDraftVersion] = useState(0);
  /** 置き場所（層）・ファイルの名前の説明・パスを短く見せる決まり（profile.json と本体のよくあるもの） */
  const [rawLayout, setRawLayout] = useState<Layout | null>(null);
  const layout = useMemo(() => compileLayout(rawLayout ?? {}), [rawLayout]);
  const reloadLayout = useCallback(() => api.layout(id).then(setRawLayout).catch(() => {}), [id]);

  const reloadThreads = useCallback(() => api.threads(id).then(setThreads).catch(() => {}), [id]);
  const reloadNotes = useCallback(() => api.notes(id).then(setNotes).catch(() => {}), [id]);
  const reloadReads = useCallback(() => api.reads(id).then(setReads).catch(() => {}), [id]);
  const reloadTours = useCallback(() => api.tours(id).then(setTours).catch(() => {}), [id]);
  const reloadGlossary = useCallback(() => api.glossary(id).then(setGlossary).catch(() => {}), [id]);
  const reloadPrimer = useCallback(() => api.primer(id).then(setPrimer).catch(() => {}), [id]);
  const reloadJaPaths = useCallback(() => api.jaStates(id).then(setJaStates).catch(() => {}), [id]);
  const reloadFiles = useCallback(() => api.files(id).then(setFiles).catch(() => {}), [id]);
  const reloadChanges = useCallback(() => {
    api.changes(id).then(setChanges).catch(() => setChanges(null)).finally(() => setChangesReady(true));
    // 変更が変わると、まとめが古くなることがある
    api.changeSummary(id).then(setChangeSummary).catch(() => {});
  }, [id]);
  const reloadGit = useCallback(() => api.gitStatus(id).then(setGit).catch(() => {}), [id]);
  /** refresh: ホスト（gh・glab）から読み直す */
  const reloadReview = useCallback(
    (refresh: boolean) => {
      setReviewBusy(true);
      return api
        .review(id, refresh)
        .then(setReview)
        .catch((e) => setReview({ threads: [], fetchedAt: "", url: "", error: e.message }))
        .finally(() => setReviewBusy(false));
    },
    [id],
  );

  useEffect(() => {
    let isRequest = false;
    // 全部を読む（はじめと、裏に回っていたタブが見えたとき。裏の間は知らせを受けていないため）
    const loadAll = () => {
      api
        .project(id)
        .then((p) => {
          setProject(p);
          isRequest = p.checkout?.kind === "request";
          if (isRequest) reloadReview(false);
        })
        .catch((e) => setError(e.message));
      reloadFiles();
      reloadChanges();
      reloadGit();
      reloadThreads();
      reloadNotes();
      reloadReads();
      reloadTours();
      reloadGlossary();
      reloadPrimer();
      reloadJaPaths();
      reloadLayout();
      api.models().then(setModels).catch(() => {});
    };
    loadAll();

    // 知らせは、画面が見えている間だけ受ける（lib/visible-sse.ts。タブを何枚開いても、つなぎの数が増えないように）
    const onEvent = (m: MessageEvent<string>) => {
      const e = JSON.parse(m.data) as ServerEvent;
      if (e.type === "threads-changed") {
        reloadThreads();
      } else if (e.type === "notes-changed") {
        reloadNotes();
      } else if (e.type === "reads-changed") {
        reloadReads();
      } else if (e.type === "ja-changed") {
        setJaTicks((t) => ({ ...t, [e.path]: (t[e.path] ?? 0) + 1 }));
        reloadJaPaths();
      } else if (e.type === "convert-changed") {
        setConvertTicks((t) => ({ ...t, [e.path]: (t[e.path] ?? 0) + 1 }));
      } else if (e.type === "tours-changed") {
        reloadTours();
      } else if (e.type === "ja-batch-changed") {
        setJaBatchVersion((v) => v + 1);
      } else if (e.type === "summary-changed") {
        api.changeSummary(id).then(setChangeSummary).catch(() => {});
      } else if (e.type === "glossary-changed") {
        reloadGlossary();
      } else if (e.type === "map-fix-changed") {
        setMapFixVersion((v) => v + 1);
      } else if (e.type === "profile-draft-changed") {
        setProfileDraftVersion((v) => v + 1);
      } else if (e.type === "live") {
        setLive((l) => ({ ...l, [e.id]: { text: e.text, activity: e.activity } }));
      } else if (e.type === "git-changed") {
        reloadGit();
        reloadChanges();
      } else if (e.type === "files-changed") {
        setLastChanged({ paths: e.paths ?? null });
        reloadFiles();
        reloadChanges();
        reloadGit();
        // 行の付け直しがあるかもしれない
        reloadThreads();
        reloadNotes();
        // 指摘の行も付け直す（ホストには聞かない）。読めなければ、今のものを出したままにする
        if (isRequest) api.review(id, false).then(setReview).catch(() => {});
        setFilesVersion((v) => v + 1);
        reloadLayout();
        // 中身が変わると、訳が古くなるかもしれない
        reloadJaPaths();
      }
    };
    return openWhileVisible(api.eventsUrl(id), onEvent, () => {
      loadAll();
      // 裏に回っていた間に変わったファイルも、読み直す
      setLastChanged({ paths: null });
      setFilesVersion((v) => v + 1);
    });
  }, [id, reloadFiles, reloadChanges, reloadGit, reloadReview, reloadThreads, reloadNotes, reloadReads, reloadTours, reloadGlossary, reloadJaPaths]);

  // .gitignore で外したファイル。切り替えがオンのときだけ読む。
  // dist などの中の変化はサーバーが見張らないので、タブが見えたときにも読み直す
  const [showIgnored] = useShowIgnored();
  const [ignored, setIgnored] = useState<Ignored>(NO_IGNORED);
  const [seen, setSeen] = useState(0);
  useEffect(() => {
    const on = () => document.visibilityState === "visible" && setSeen((v) => v + 1);
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  useEffect(() => {
    if (!showIgnored) return setIgnored(NO_IGNORED);
    let alive = true;
    setIgnored((v) => ({ ...v, busy: true }));
    api
      .ignoredFiles(id)
      .then((r) => alive && setIgnored({ ...r, set: new Set(r.files), busy: false, error: "" }))
      .catch((e) => alive && setIgnored({ ...NO_IGNORED, error: e.message }));
    return () => {
      alive = false;
    };
  }, [id, showIgnored, filesVersion, seen]);

  // 回答が終わった質問の途中経過は捨てる
  useEffect(() => {
    setLive((l) => {
      const pending = new Set(threads.filter((t) => t.status === "pending").map((t) => t.id));
      const next = Object.fromEntries(Object.entries(l).filter(([k]) => pending.has(k)));
      return Object.keys(next).length === Object.keys(l).length ? l : next;
    });
  }, [threads]);

  return {
    project,
    files,
    ignored,
    threads,
    notes,
    reads,
    tours,
    glossary,
    primer,
    jaStates,
    jaTicks,
    convertTicks,
    live,
    models,
    error,
    filesVersion,
    lastChanged,
    jaBatchVersion,
    mapFixVersion,
    profileDraftVersion,
    layout,
    reloadThreads,
    changes,
    changesReady,
    reloadChanges,
    git,
    reloadGit,
    review,
    reviewQuestions,
    reviewBusy,
    changeSummary,
    reloadReview,
  };
}

export type ProjectData = ReturnType<typeof useProjectData>;
