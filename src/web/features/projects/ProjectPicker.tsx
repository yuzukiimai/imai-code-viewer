// 見るフォルダを選ぶ画面。最近開いたもの・フォルダをたどる・パスを入力する、の 3 つの方法で選べる。
import { useEffect, useState } from "preact/hooks";
import type { BrowseResult, ProjectInfo } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { navigate } from "../../app/route.ts";

export function ProjectPicker() {
  const [recent, setRecent] = useState<ProjectInfo[]>([]);
  const [dir, setDir] = useState<BrowseResult | null>(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api.projects().then(setRecent).catch((e) => setError(e.message));
    api.browse().then(setDir).catch((e) => setError(e.message));
  }, []);

  const open = async (path: string) => {
    setError("");
    try {
      const p = await api.openProject(path);
      navigate({ page: "project", id: p.id, file: null, lines: null });
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const go = (path: string) => api.browse(path).then(setDir).catch((e) => setError(e.message));
  const forget = async (id: string) => {
    await api.forgetProject(id);
    setRecent(await api.projects());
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
                <button class="link" title="一覧から外す（保存した質問は消えません）" onClick={() => forget(p.id)}>
                  外す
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
        </form>
      </section>

      {dir && (
        <section>
          <h2>フォルダをたどって開く</h2>
          <div class="picker-cwd">
            <code>{dir.path}</code>
            <button onClick={() => open(dir.path)}>このフォルダを開く</button>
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
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
