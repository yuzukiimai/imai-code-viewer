// 見るフォルダを選ぶ画面。最近開いたもの・フォルダをたどる・パスを入力する、の 3 つの方法で選べる。
// フォルダの保存データを消せる（最近開いたもの・一覧から外したもの）。
import { useEffect, useState } from "preact/hooks";
import type { BrowseResult, ProjectDataSummary, ProjectInfo } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { navigate, routeUrl } from "../../app/route.ts";

export function ProjectPicker() {
  const [recent, setRecent] = useState<ProjectInfo[]>([]);
  const [dir, setDir] = useState<BrowseResult | null>(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  /** 一覧に無いフォルダ（「外す」で外したもの）のデータ */
  const [orphans, setOrphans] = useState<ProjectDataSummary[]>([]);
  const reload = async () => {
    setRecent(await api.projects());
    setOrphans(await api.orphanData());
  };

  useEffect(() => {
    reload().catch((e) => setError(e.message));
    api.browse().then(setDir).catch((e) => setError(e.message));
  }, []);

  /** フォルダを開く。tab なら、ブラウザの別のタブで開く（今のタブはそのまま） */
  const open = async (path: string, tab = false) => {
    setError("");
    // 別のタブは、押したその場で先に開いておく（フォルダを登録する返事を待ってから開くと、ブラウザがポップアップとして止めるため）
    const w = tab ? window.open("about:blank", "_blank") : null;
    try {
      const p = await api.openProject(path);
      const r = { page: "project", id: p.id, file: null, lines: null } as const;
      if (!tab) return navigate(r);
      if (w) w.location.href = routeUrl(r);
      else location.href = routeUrl(r);
      // 新しく登録したフォルダは「最近開いたフォルダ」にも出す
      reload().catch(() => {});
    } catch (e) {
      w?.close();
      setError((e as Error).message);
    }
  };
  const tabLink = (path: string) => (
    <button class="link" title="このフォルダを、ブラウザの別のタブで開く（今のタブはそのまま）" onClick={() => open(path, true)}>
      別のタブで開く ↗
    </button>
  );
  const go = (path: string) => api.browse(path).then(setDir).catch((e) => setError(e.message));
  const forget = async (id: string) => {
    await api.forgetProject(id);
    await reload();
  };
  /** 保存したデータを全部消す。消す前に、消えるものを見せて確かめる。orphan は一覧から外したフォルダのもの */
  const purge = async (id: string, orphan = false) => {
    setError("");
    try {
      const d = orphan ? orphans.find((o) => o.id === id) : await api.projectData(id);
      if (!d) return;
      const msg = `「${d.name}」の保存データを全部消${orphan ? "します" : "して、一覧から外します"}。元に戻せません。\n\n${summaryLines(d)}\n\n合わせて ${sizeLabel(d.bytes)}。見ているフォルダ${d.root ? `（${d.root}）` : ""}のコードには触りません。`;
      if (!confirm(msg)) return;
      const r = orphan ? await api.purgeOrphan(id) : await api.purgeProject(id);
      if (r.warnings.length) setError(`消しましたが、一部は片付けられませんでした: ${r.warnings.join(" / ")}`);
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <main class="picker">
      <h1>Imai-Code-Viewer</h1>
      <p class="sub">読みたいフォルダを選んでください。git のリポジトリでも、普通のフォルダでも開けます。</p>
      {error && <p class="error">{error}</p>}

      {recent.length > 0 && (
        <section>
          <h2>最近開いたフォルダ</h2>
          <ul class="picker-list">
            {recent.map((p) => (
              <li key={p.id}>
                <button class="picker-item" onClick={() => navigate({ page: "project", id: p.id, file: null, lines: null })}>
                  <strong>{p.name}</strong>
                  {p.isGit && <span class="badge">git</span>}
                  <small>{p.root}</small>
                </button>
                <a class="link" href={routeUrl({ page: "project", id: p.id, file: null, lines: null })} target="_blank" rel="noopener" title="このフォルダを、ブラウザの別のタブで開く（今のタブはそのまま）">
                  別のタブで開く ↗
                </a>
                <button class="link" title="一覧から外す（保存した質問は消えません）" onClick={() => forget(p.id)}>
                  外す
                </button>
                <button class="link danger" title="質問・メモ・日本語訳・取り出した PR/MR など、このフォルダの保存データを全部消す（消す前に確かめます）" onClick={() => purge(p.id)}>
                  データを消す
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {orphans.length > 0 && (
        <section>
          <h2>一覧に無いフォルダのデータ</h2>
          <p class="sub">「外す」で一覧から外したフォルダの保存データです。同じフォルダをもう一度開くと、このデータが戻ります。</p>
          <ul class="picker-list">
            {orphans.map((o) => (
              <li key={o.id}>
                <div class="picker-item">
                  <strong>{o.name}</strong>
                  <small>
                    {sizeLabel(o.bytes)}
                    {summaryShort(o)}
                  </small>
                </div>
                <button class="link danger" title="このフォルダの保存データを全部消す（消す前に確かめます）" onClick={() => purge(o.id, true)}>
                  データを消す
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2>パスを入力して開く</h2>
        <form
          class="picker-path"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim()) open(typed.trim());
          }}
        >
          <input value={typed} onInput={(e) => setTyped(e.currentTarget.value)} placeholder="/Users/you/projects/foo" />
          <button type="submit">開く</button>
          <button type="button" disabled={!typed.trim()} title="このフォルダを、ブラウザの別のタブで開く（今のタブはそのまま）" onClick={() => open(typed.trim(), true)}>
            別のタブで開く ↗
          </button>
        </form>
      </section>

      {dir && (
        <section>
          <h2>フォルダをたどって開く</h2>
          <div class="picker-cwd">
            <code>{dir.path}</code>
            <button onClick={() => open(dir.path)}>このフォルダを開く</button>
            <button title="このフォルダを、ブラウザの別のタブで開く（今のタブはそのまま）" onClick={() => open(dir.path, true)}>
              別のタブで開く ↗
            </button>
          </div>
          <ul class="picker-list dirs">
            {dir.parent && (
              <li>
                <button class="picker-item" onClick={() => go(dir.parent!)}>
                  ↑ 上のフォルダへ
                </button>
              </li>
            )}
            {dir.dirs.map((d) => (
              <li key={d.path}>
                <button class="picker-item" onClick={() => go(d.path)}>
                  📁 {d.name}
                  {d.isGit && <span class="badge">git</span>}
                </button>
                <button class="link" onClick={() => open(d.path)}>
                  開く
                </button>
                {tabLink(d.path)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

/** 消えるものの数（0 のものは出さない） */
function counts(d: ProjectDataSummary): [string, number][] {
  return (
    [
      ["質問", d.threads],
      ["メモ", d.notes],
      ["日本語訳を付けたファイル", d.jaFiles],
      ["コードツアー", d.tours],
      ["用語集", d.glossary],
      ["取り出した PR/MR・ブランチ（フォルダごと消す）", d.checkouts],
    ] as [string, number][]
  ).filter(([, n]) => n);
}
/** 確かめる画面の、消えるものの行 */
function summaryLines(d: ProjectDataSummary): string {
  const items = counts(d);
  const lines = items.length ? items.map(([k, n]) => `・${k}: ${n}`).join("\n") : "・（質問・メモ・訳などはありません）";
  return `${lines}\n・そのほか（読んだ記録・設定 profile.json・変換の結果など）`;
}
/** 一覧の行の、短い説明（・質問 2・メモ 1） */
const summaryShort = (d: ProjectDataSummary) => counts(d).map(([k, n]) => `・${k.replace(/（.*）$/, "")} ${n}`).join("");

/** バイトを読みやすく（1.2 MB など） */
function sizeLabel(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
