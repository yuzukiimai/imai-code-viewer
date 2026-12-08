// 全体の地図のページ。?map=overview で開く。
// - 設計の考え方: profile の map.sections（文は Markdown）。例のコードは、開くたびに今のファイルから取ってくる（書いた時点の写しは持たない）
// - フォルダの役割: profile の map.dirsDoc の文書の表（1 列目がパス）。無ければ、置き場所（layers）の説明が付くフォルダ
// - URL の一覧・DB のテーブル・画面の一覧: 読み手（server/code/readers.ts）で読んだもの
// - 機能の一覧: それぞれの地図を開く
import { type ComponentChildren, createContext } from "preact";
import { useContext, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { dirsFromDoc, liveSlice } from "../../../shared/map-guide.ts";
import type { MapCheck, MapDiagram, MapFixState, MapGuide, MapPiece, MapProblem, MapSection, RouteInfo } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { REVEAL_DIR_EVENT } from "../../lib/handoff.ts";
import { highlight } from "../../lib/highlight.ts";
import { markdownToHtml } from "../../lib/markdown/render.ts";
import { ModelSelect, useJobModel } from "../learn/ModelSelect.tsx";
import { useRichContent } from "../markdown/useRichContent.ts";
import { useWorkspace } from "../workspace/context.ts";

const NAV: [string, string][] = [
  ["arch", "設計の考え方"],
  ["dirs", "フォルダの役割"],
  ["api", "URL の一覧"],
  ["db", "DB のテーブル"],
  ["screens", "画面の一覧"],
  ["feats", "機能の一覧"],
];
const jump = (id: string) => document.getElementById(`map-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

/** 比べる元と合わない所（章の番号ごと）と、直しを反映した文の id。章の中で使う */
const FixCtx = createContext<{ problems: Map<number, MapProblem[]>; fixed: Set<string>; revert: (id: string) => void }>({ problems: new Map(), fixed: new Set(), revert: () => {} });

export function Overview() {
  const ws = useWorkspace();
  const [guide, setGuide] = useState<MapGuide | null>(null);
  const [fixed, setFixed] = useState<string[]>([]);
  const [check, setCheck] = useState<MapCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const recheck = () => {
    setChecking(true);
    api
      .mapCheck(ws.id)
      .then(setCheck)
      .catch((e: Error) => setCheck({ at: new Date().toISOString(), error: e.message }))
      .finally(() => setChecking(false));
  };
  useEffect(() => {
    api
      .mapGuide(ws.id)
      .then((r) => (setGuide(r.guide), setFixed(r.fixed)))
      .catch(() => setGuide({ sections: [] }));
  }, [ws.id, ws.mapFixVersion]);
  useEffect(recheck, [ws.id]);
  const problems = useMemo(() => {
    const m = new Map<number, MapProblem[]>();
    if (check && "problems" in check) for (const p of check.problems) (m.get(p.section) ?? m.set(p.section, []).get(p.section)!).push(p);
    return m;
  }, [check]);
  const fix = useMemo(() => ({ problems, fixed: new Set(fixed), revert: (id: string) => void api.mapFixAct(ws.id, "revert", id).catch((e: Error) => alert(e.message)) }), [problems, fixed, ws.id]);
  const rd = ws.readers;
  return (
    <div class="overview">
      <h1>全体の地図</h1>
      <div class="ov-nav">
        {NAV.map(([id, label]) => (
          <button class="chip" onClick={() => jump(id)}>
            {label}
          </button>
        ))}
      </div>
      <section id="map-arch">
        <h2>
          設計の考え方 <small>profile.json の map.sections に書いたもの</small>
        </h2>
        {guide && (guide.sections.length > 0 || guide.intro) && <CheckBanner check={check} checking={checking} recheck={recheck} />}
        {guide && (guide.sections.length > 0 || guide.intro) && <FixBar check={check} />}
        <FixCtx.Provider value={fix}>{!guide ? <p class="sub">読み込んでいます…</p> : <Guide guide={guide} />}</FixCtx.Provider>
        {guide?.diagram && <LayerDiagram d={guide.diagram} />}
      </section>
      <Dirs doc={guide?.dirsDoc} />
      {!rd ? (
        <p class="sub">URL・テーブル・画面を読み込んでいます…</p>
      ) : (
        <>
          <Routes routes={rd.routes} />
          <Tables />
          <Screens />
        </>
      )}
      <Features />
    </div>
  );
}

// ---- 層の図（profile の map.diagram） ----
function LayerDiagram({ d }: { d: MapDiagram }) {
  const ws = useWorkspace();
  const where = (p: string) => {
    const dir = p.replace(/\/$/, "");
    return ws.dirSet.has(dir) ? "dir" : ws.fileSet.has(p) ? "file" : null;
  };
  const open = (p: string) => {
    const w = where(p);
    if (w === "dir") dispatchEvent(new CustomEvent(REVEAL_DIR_EVENT, { detail: p.replace(/\/$/, "") }));
    else if (w === "file") ws.openFile(p);
  };
  return (
    <>
      <h3>
        層の図 <small>箱を押すと、そのフォルダやファイルが開きます</small>
      </h3>
      <div class="acols">
        {d.columns.map((c) => (
          <div key={c.title}>
            <h4>
              {c.title} {c.note && <small>{c.note}</small>}
            </h4>
            <div class="alayers">
              {c.rows.map((r, i) =>
                "arrow" in r ? (
                  <i class="down" key={i}>
                    {r.arrow}
                  </i>
                ) : (
                  <div class="arow" key={i}>
                    {r.boxes.map((b) => {
                      const ok = !!b.path && !!where(b.path);
                      return (
                        <button
                          key={b.name}
                          class={`abox${b.core ? " core" : ""}`}
                          disabled={!ok}
                          title={b.path ? (ok ? `${b.path} を開く` : `${b.path} が見つかりません`) : undefined}
                          onClick={() => b.path && open(b.path)}
                        >
                          <b>{b.name}</b>
                          {b.desc && <span>{b.desc}</span>}
                          {b.path && <code>{b.path}</code>}
                        </button>
                      );
                    })}
                  </div>
                ),
              )}
            </div>
          </div>
        ))}
      </div>
      {d.note && <p class="sub">{d.note}</p>}
    </>
  );
}

// ---- 設計の考え方 ----
function Guide({ guide }: { guide: MapGuide }) {
  if (!guide.sections.length && !guide.intro)
    return (
      <p class="sub">
        まだ書いていません。profile.json の <code>map.sections</code> に、章（title・one・like・body・rules・mistakes・examples・links）を書くと、ここに出ます（README の「プロジェクトごとの設定」）。
      </p>
    );
  return (
    <>
      {guide.intro && (
        <Fixed id="intro">
          <Md text={guide.intro} />
        </Fixed>
      )}
      <SectionProblems i={-1} />
      {guide.sections.map((s, i) => (
        <Section key={s.title} s={s} i={i} />
      ))}
    </>
  );
}

const stamp = (iso: string) => new Date(iso).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });

/** 説明が、比べる元のコードと合っているか */
function CheckBanner({ check, checking, recheck }: { check: MapCheck | null; checking: boolean; recheck: () => void }) {
  const again = (
    <button class="mini" disabled={checking} onClick={recheck}>
      {checking ? "確かめています…" : "確かめ直す"}
    </button>
  );
  if (!check) return <p class="archcheck">説明のリンク・例・名前が、比べる元のコードと合っているかを確かめています…</p>;
  if ("error" in check)
    return (
      <p class="archcheck bad">
        ⚠ 比べる元と比べられませんでした（{check.error}）。{stamp(check.at)} {again}
      </p>
    );
  const where = `${check.ref}（${check.commit}）`;
  const n = check.problems.length;
  return n ? (
    <p class="archcheck bad">
      ⚠ 説明のリンク・例・名前のうち {n} か所が、{where} のコードと合いません（各章の ⚠）。コードが変わって、説明が古くなったかもしれません。{stamp(check.at)} に確かめました。 {again}
    </p>
  ) : (
    <p class="archcheck ok">
      ✓ 説明のリンク・例の目印・文の中の名前は、すべて {where} のコードにあります（{stamp(check.at)}）。今いるブランチや手元の変更とは比べていません。文の中身が正しいかまでは確かめていません。 {again}
    </p>
  );
}

/** 説明の文を、今のコードに合わせて直す案（Claude） */
function FixBar({ check }: { check: MapCheck | null }) {
  const ws = useWorkspace();
  const [st, setSt] = useState<MapFixState | null>(null);
  const [model, setModel] = useJobModel();
  const [error, setError] = useState("");
  useEffect(() => {
    api.mapFix(ws.id).then(setSt).catch(() => {});
  }, [ws.id, ws.mapFixVersion]);
  const job = st?.job;
  const act = (a: "apply" | "dismiss", id: string) => api.mapFixAct(ws.id, a, id).then(setSt).catch((e: Error) => setError(e.message));
  const hasProblems = !!check && "problems" in check && check.problems.length > 0;
  return (
    <div class="archfix">
      {hasProblems && (
        <div class="learn-form">
          <ModelSelect value={model} onChange={setModel} />
          <button
            disabled={job?.status === "pending"}
            title="合わない所がある章の文を Claude に渡し、今のコードを読んで直す案を作らせる。反映するまで、説明は変わりません"
            onClick={() => (setError(""), api.startMapFix(ws.id, model).then(setSt).catch((e: Error) => setError(e.message)))}
          >
            説明を今のコードに合わせて直す案を作る（Claude）
          </button>
        </div>
      )}
      {job?.status === "pending" && (
        <p class="sub">
          <span class="spinner" /> コードを読んで、直す案を作っています。数分かかることがあります
        </p>
      )}
      {job?.status === "error" && <p class="error">直す案を作れませんでした: {job.error}</p>}
      {job?.status === "done" && !job.proposals.length && <p class="sub">直す案はありません（{job.at && stamp(job.at)}）。</p>}
      {error && <p class="error">{error}</p>}
      {!!job?.proposals.length && (
        <div class="afprops">
          <p class="sub">
            直す案 {job.proposals.length} 件{job.model ? `（${ws.models.find((m) => m.id === job.model)?.label ?? job.model}）` : ""}。反映すると、この画面の説明が変わります（profile.json は書き換えません）。
          </p>
          {job.proposals.map((x) => (
            <div class="afprop" key={x.id}>
              <b>{x.section}</b>
              <div class="afbefore">
                <b class="lbl">今の文</b>
                <Md text={x.before} />
              </div>
              <div class="afafter">
                <b class="lbl">直し案</b>
                <Md text={x.after} />
              </div>
              {x.reason && <div class="afwhy">{x.reason}</div>}
              <div class="hbtns">
                <button class="mini primary" onClick={() => act("apply", x.id)}>
                  反映する
                </button>
                <button class="mini" onClick={() => act("dismiss", x.id)}>
                  反映しない
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** 直しを反映した文なら、印と「元に戻す」を付ける */
function Fixed({ id, children }: { id: string; children: ComponentChildren }) {
  const fx = useContext(FixCtx);
  if (!fx.fixed.has(id)) return <>{children}</>;
  return (
    <div class="afixed">
      {children}
      <small class="sub">
        Claude の直しを反映した文です。{" "}
        <button class="link" onClick={() => fx.revert(id)}>
          元に戻す
        </button>
      </small>
    </div>
  );
}

/** その章の、比べる元と合わない所 */
function SectionProblems({ i }: { i: number }) {
  const ps = useContext(FixCtx).problems.get(i);
  if (!ps?.length) return null;
  return (
    <ul class="archstale">
      {ps.map((p) => (
        <li>
          ⚠{" "}
          {p.kind === "file" ? (
            <>
              <code>{p.path}</code> が比べる元にありません
            </>
          ) : p.kind === "find" ? (
            <>
              <code>{p.path}</code> に「{p.find}」がありません
            </>
          ) : (
            <>
              名前 <code>{p.name}</code> が比べる元のコードに見つかりません
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

function Md({ text, cls = "" }: { text: string; cls?: string }) {
  const ws = useWorkspace();
  const ref = useRef<HTMLDivElement>(null);
  const onClick = useRichContent(ref, [text], { terms: true });
  const html = markdownToHtml(text, { dir: "", isFile: (p) => ws.fileSet.has(p), isDir: (p) => ws.dirSet.has(p), imageUrl: (p) => api.rawUrl(ws.id, p) });
  return <div class={`md ${cls}`} ref={ref} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />;
}

function Section({ s, i }: { s: MapSection; i: number }) {
  const ws = useWorkspace();
  const fx = useContext(FixCtx);
  const part = (label: string, text: string | undefined, cls: string) =>
    text && (
      <Fixed id={`${i}.${cls.slice(1)}`}>
        <div class={`ar-part ${cls}`}>
          <b class="lbl">{label}</b>
          <Md text={text} />
        </div>
      </Fixed>
    );
  return (
    <details class="arch" open>
      <summary>
        {fx.problems.has(i) && "⚠ "}
        {s.title}
      </summary>
      <div class="archbody">
        <SectionProblems i={i} />
        {part("ひとことで", s.one, "aone")}
        {part("たとえると", s.like, "alike")}
        {s.body && (
          <Fixed id={`${i}.body`}>
            <Md text={s.body} />
          </Fixed>
        )}
        {part("無いと何が困るか", s.without, "awithout")}
        {part("このリポジトリでの決まり", s.rules, "arules")}
        {s.images?.map((im) => (
          <figure class="archfig">
            <img src={api.rawUrl(ws.id, im.path)} alt={im.caption ?? im.path} loading="lazy" />
            <figcaption>{im.caption ?? im.path}</figcaption>
          </figure>
        ))}
        {s.examples?.map((e) => (
          <>
            <p class="archex">{e.label}</p>
            <LiveCode pieces={e.pieces} />
          </>
        ))}
        {part("よくある間違い", s.mistakes, "amistakes")}
        {!!s.links?.length && (
          <div class="flinks">
            {s.links.map((l) => (
              <FindLink path={l.path} find={l.find} label={l.label} />
            ))}
          </div>
        )}
      </div>
    </details>
  );
}

/** そのファイルの、find の文字を含む行を開くボタン。ファイルが無いか、文字が見つからなければ ⚠ */
function FindLink({ path, find, label }: { path: string; find?: string; label: string }) {
  const ws = useWorkspace();
  const [line, setLine] = useState<number | null | undefined>(find ? undefined : 1);
  useEffect(() => {
    if (!find || !ws.fileSet.has(path)) return;
    let alive = true;
    api
      .file(ws.id, path)
      .then((f) => alive && setLine(("text" in f ? f.text.split("\n").findIndex((l) => l.includes(find)) : -1) + 1 || null))
      .catch(() => alive && setLine(null));
    return () => {
      alive = false;
    };
  }, [ws.id, path, find, ws.filesVersion, ws.fileSet]);
  if (!ws.fileSet.has(path))
    return (
      <span class="flink gone" title={`${path} がありません`}>
        ⚠ {label}（{path} がありません）
      </span>
    );
  const stale = line === null;
  return (
    <button class={`mlink flink ${stale ? "stale" : ""}`} title={stale ? `目印「${find}」が今のファイルに見つかりません。コードが変わったかもしれません` : path} onClick={() => ws.openFile(path, line && line > 1 ? { start: line, end: line } : null)}>
      {stale && "⚠ "}
      {label}
    </button>
  );
}

/** 今のコードを、その場で取ってくる抜粋 */
function LiveCode({ pieces }: { pieces: MapPiece[] }) {
  const ws = useWorkspace();
  const [parts, setParts] = useState<{ pc: MapPiece; r: ReturnType<typeof liveSlice> }[] | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all(
      pieces.map(async (pc) => {
        const f = ws.fileSet.has(pc.path) ? await api.file(ws.id, pc.path).catch(() => null) : null;
        return { pc, r: f && "text" in f ? liveSlice(pc, f.text.split("\n")) : null };
      }),
    ).then((x) => alive && setParts(x));
    return () => {
      alive = false;
    };
  }, [ws.id, JSON.stringify(pieces), ws.filesVersion, ws.fileSet]);
  if (!parts) return <pre class="archcode">今のコードを読み込んでいます…</pre>;
  const code = parts.map(({ pc, r }) => (r ? r.text : `// ⚠ ${pc.path} に「${pc.find}」が見つかりません（コードが変わったかもしれません）`)).join("\n\n…\n\n");
  const lang = pieces[0]?.path ?? "x.ts";
  return (
    <div class="livecode">
      {parts.some((x) => !x.r) && <p class="archstale">⚠ この例のコードの場所が、今のファイルに見つかりません。コードが変わって、説明が古くなったかもしれません。</p>}
      <pre class="archcode" dangerouslySetInnerHTML={{ __html: highlight(code, lang).join("\n") }} />
      <div class="livefrom">
        今のコード:{" "}
        {parts
          .filter((x) => x.r)
          .map(({ pc, r }, i) => (
            <>
              {i > 0 && "・"}
              <button class="mlink" onClick={() => ws.openFile(pc.path, { start: r!.start, end: r!.end })}>
                {ws.layout.shortPath(pc.path)}:{r!.start}
                {r!.end > r!.start ? `〜${r!.end}` : ""}
              </button>
            </>
          ))}
      </div>
    </div>
  );
}

// ---- フォルダの役割 ----
function Dirs({ doc }: { doc?: string }) {
  const ws = useWorkspace();
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    if (!doc) return setText(null);
    api
      .file(ws.id, doc)
      .then((f) => setText("text" in f ? f.text : ""))
      .catch(() => setText(""));
  }, [ws.id, doc]);
  const fromDoc = useMemo(() => (text ? dirsFromDoc(text) : null), [text]);
  // 文書が無いときは、置き場所の説明が付くフォルダ（2 段まで）
  const fallback = useMemo(() => {
    const dirs = [...ws.dirSet].filter((d) => d.split("/").length <= 2 && !d.split("/").some((x) => x.startsWith(".") || x === "node_modules")).sort();
    return dirs.flatMap((d) => {
      const l = ws.layout.layerOf(`${d}/x`);
      return l && l.dir !== "" ? [{ path: `${d}/`, cells: [`${l.name}。${l.desc}`] }] : [];
    });
  }, [ws.dirSet, ws.layout]);
  const rows = fromDoc?.rows.length ? fromDoc.rows : fallback;
  const head = fromDoc?.rows.length ? fromDoc.head : ["役割（置き場所の説明から）"];
  const under = (p: string) => ws.files.filter((f) => (p.endsWith("/") ? f.startsWith(p) : f === p || f.startsWith(`${p}/`)));
  const open = (p: string) => {
    const dir = p.replace(/\/$/, "");
    if (ws.dirSet.has(dir)) dispatchEvent(new CustomEvent(REVEAL_DIR_EVENT, { detail: dir }));
    else if (ws.fileSet.has(p)) ws.openFile(p);
  };
  return (
    <section id="map-dirs">
      <h2>
        フォルダの役割 <small>{fromDoc?.rows.length ? `${doc} の表から作っています` : "profile.json の map.dirsDoc に、フォルダの表がある文書を書くと、その表を出します。今は置き場所（layers）の説明から"}</small>
      </h2>
      {!rows.length ? (
        <p class="sub">説明の付くフォルダがありません。</p>
      ) : (
        <div class="scroll">
          <table class="mtable">
            <thead>
              <tr>
                <th>パス</th>
                {head.map((h) => (
                  <th>{h}</th>
                ))}
                <th>ファイル</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const fs = under(r.path);
                const read = fs.filter((f) => ws.reads[f]).length;
                return (
                  <tr key={r.path}>
                    <td>
                      <button class="mlink" disabled={!fs.length} onClick={() => open(r.path)}>
                        {r.path}
                      </button>
                    </td>
                    {r.cells.map((c) => (
                      <td>
                        <Md text={c} cls="inline" />
                      </td>
                    ))}
                    <td class="num">
                      {fs.length ? (
                        <>
                          {fs.length}
                          {read > 0 && <small>（読んだ {read}）</small>}
                        </>
                      ) : (
                        <small>無い</small>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---- URL の一覧 ----
const WHERE: Record<string, string> = { param: "URL の中（:id など）", query: "URL の ? の後ろ", json: "本文（JSON）", form: "本文（フォーム）", header: "ヘッダー", cookie: "Cookie" };
const STATUS: Record<number, string> = { 200: "成功", 201: "作った", 204: "成功（中身なし）", 400: "入力が正しくない", 401: "ログインが要る", 403: "許されていない", 404: "見つからない", 409: "重複している", 422: "入力を処理できない", 500: "想定外のエラー", 503: "今は使えない" };

function Routes({ routes }: { routes: RouteInfo[] }) {
  const ws = useWorkspace();
  return (
    <section id="map-api">
      <h2>
        URL の一覧 <small>Hono・Express の書き方から作っています（{routes.length} 個）。URL を押すと、その処理へ飛びます</small>
      </h2>
      {!routes.length ? (
        <p class="sub">URL の定義が見つかりません（profile.json の readers.routes で読むファイルを決められます）。</p>
      ) : (
        <div class="scroll">
          <table class="mtable apitable">
            <thead>
              <tr>
                <th>メソッド</th>
                <th>URL</th>
                <th>何をするか</th>
                <th>受け取る入力・返す状態</th>
              </tr>
            </thead>
            <tbody>
              {routes.map((r) => (
                <tr key={`${r.method} ${r.url} ${r.file}`}>
                  <td>
                    <span class={`meth m-${r.method.toLowerCase()}`}>{r.method}</span>
                    {r.kind && <span class="mkind">{r.kind}</span>}
                  </td>
                  <td>
                    <button class="mlink" onClick={() => ws.openFile(r.file, { start: r.line, end: r.line })}>
                      {r.url}
                    </button>
                    <button class="mini flowbtn" title="この URL を叩くと、どの関数がどの順に動き、どのテーブルを読み書きするか" onClick={() => ws.openMap(`flow:${r.method} ${r.url}`)}>
                      処理の流れ ▸
                    </button>
                    <small class="mfile">
                      {ws.layout.shortPath(r.file)}:{r.line}
                    </small>
                  </td>
                  <td>
                    {r.desc}
                    <small class="dfrom">（{r.descFrom}）</small>
                    {r.service && (
                      <div class="dsvc">
                        処理:{" "}
                        {r.service.path ? (
                          <button class="mlink" onClick={() => ws.openFile(r.service!.path, { start: r.service!.line, end: r.service!.line })}>
                            {r.service.name}
                          </button>
                        ) : (
                          r.service.name
                        )}
                      </div>
                    )}
                  </td>
                  <td>
                    {r.inputs?.length ? (
                      r.inputs.map((i) => (
                        <div>
                          <span class="iw">{WHERE[i.where] ?? i.where}</span> <code>{i.schema}</code>
                        </div>
                      ))
                    ) : (
                      <small class="mfile">入力の決まりなし</small>
                    )}
                    {!!r.statuses?.length && (
                      <div class="sts">
                        {r.statuses.map((s) => (
                          <span class={`st st${String(s)[0]}`} title={STATUS[s] ?? ""}>
                            {s}
                            {STATUS[s] ? ` ${STATUS[s]}` : ""}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p class="hint">メソッドの意味: GET は読む、POST は作る、PUT・PATCH は書き換える、DELETE は消す。:id のような部分には、実際の値が入る。SSE はサーバーから送り続ける接続、WebSocket は双方向の接続。</p>
      <p class="hint">「何をするか」は、処理を受け持つ 〇〇Service のクラスの上のコメントから取っています。無ければルートの上のコメント、それも無ければメソッドと URL から作っています。入力は validator("json", 〇〇Schema) のような書き方から、返す状態はコードに書いてある数（c.json(…, 404) など）から。</p>
    </section>
  );
}

// ---- DB のテーブル ----
function Tables() {
  const ws = useWorkspace();
  const rd = ws.readers!;
  const go = (name: string) => document.getElementById(`map-t-${name}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  return (
    <section id="map-db">
      <h2>
        DB のテーブル <small>Drizzle・Prisma の書き方から作っています（{rd.tables.length} 個）。テーブル名を押すと定義へ、→ を押すとつながる先のテーブルへ</small>
      </h2>
      {!rd.tables.length ? (
        <p class="sub">テーブルの定義が見つかりません（profile.json の readers.tables で読むファイルを決められます）。</p>
      ) : (
        <div class="dbgrid">
          {rd.tables.map((t) => (
            <div class="dbt" id={`map-t-${t.name}`} key={`${t.file}:${t.name}`}>
              <button class="mlink dbname" onClick={() => ws.openFile(t.file, { start: t.line, end: t.line })}>
                {t.name}
              </button>
              {t.comment && <p>{t.comment}</p>}
              <table>
                <tbody>
                  {t.columns.map((c) => (
                    <>
                      <tr title={c.comment}>
                        <td class="cname">{c.column}</td>
                        <td class="ctype">{c.type}</td>
                        <td class="cflags">
                          {c.pk && <em class="dbf pk">PK</em>}
                          {c.notNull && !c.pk && <em class="dbf nn">必須</em>}
                          {c.unique && <em class="dbf uq">重複なし</em>}
                          {c.hasDefault && <em class="dbf df">初期値</em>}
                          {c.ref && (
                            <button class="dbf fk" title={`${c.ref.table}.${c.ref.col}`} onClick={() => go(c.ref!.table)}>
                              → {c.ref.table}
                            </button>
                          )}
                        </td>
                      </tr>
                      {c.comment && (
                        <tr class="ccomment">
                          <td colSpan={3}>{c.comment}</td>
                        </tr>
                      )}
                    </>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
      {!!rd.enums?.length && (
        <p class="hint">
          列挙型（決まった値だけを入れられる型）:{" "}
          {rd.enums.map((e, i) => (
            <>
              {i > 0 && "、"}
              <button class="mlink" onClick={() => ws.openFile(e.file, { start: e.line, end: e.line })}>
                {e.name}
              </button>
              （{e.values.join("・")}）
            </>
          ))}
        </p>
      )}
      <p class="hint">印の意味: PK は主キー（1 行を見分ける列）、必須は NOT NULL（空にできない）、重複なしは UNIQUE、初期値は入れなかったときに入る値があるもの、→ は外部キー（ほかのテーブルの行を指す列）。列名にマウスを置くと、コメントが出ます。</p>
    </section>
  );
}

// ---- 画面の一覧 ----
function Screens() {
  const ws = useWorkspace();
  const rd = ws.readers!;
  const feats = (file: string) => (ws.featureList ?? []).filter((f) => f.kind !== "screen" && f.kind !== "table" && f.kind !== "start" && f.files.includes(file));
  return (
    <section id="map-screens">
      <h2>
        画面の一覧 <small>ファイルの場所で URL が決まるルーター（TanStack Router・Next.js）から作っています（{rd.screens.length} 個）</small>
      </h2>
      {!rd.screens.length ? (
        <p class="sub">画面のファイルが見つかりません（profile.json の readers.screens で決められます）。</p>
      ) : (
        <div class="scroll">
          <table class="mtable">
            <thead>
              <tr>
                <th>URL</th>
                <th>ファイル</th>
                <th>呼んでいる URL・入っている機能</th>
              </tr>
            </thead>
            <tbody>
              {rd.screens.map((s) => {
                const scr = ws.featureList?.find((f) => f.id === `screen:${s.url}`);
                const calls = [...new Set((scr?.files ?? [s.file]).flatMap((f) => rd.calls[f] ?? []).map((c) => `${c.method} ${c.url}`))];
                return (
                  <tr key={s.file}>
                    <td>
                      <b>{s.url}</b>
                      {s.comment && <small class="mfile">{s.comment}</small>}
                      {!s.layout && (
                        <button class="mini flowbtn" title="この画面の部品・フック・関数と、呼ぶ URL" onClick={() => ws.openMap(`flow:SCREEN ${s.url}`)}>
                          画面の流れ ▸
                        </button>
                      )}
                      {scr && (
                        <button class="mini flowbtn" onClick={() => ws.openMap(scr.id)}>
                          地図 ▸
                        </button>
                      )}
                    </td>
                    <td>
                      <button class="mlink" onClick={() => ws.openFile(s.file)}>
                        {ws.layout.shortPath(s.file)}
                      </button>
                    </td>
                    <td>
                      {calls.map((c) => (
                        <code class="callchip">{c}</code>
                      ))}
                      {feats(s.file).map((f) => (
                        <button class="chip" onClick={() => ws.setFeature(f.id)}>
                          {f.name}
                        </button>
                      ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---- 機能の一覧 ----
function Features() {
  const ws = useWorkspace();
  const list = ws.featureList ?? [];
  const kinds = [...new Map(list.map((f) => [f.kind, f])).values()];
  return (
    <section id="map-feats">
      <h2>
        機能の一覧 <small>機能ごとに、つながりの地図を開けます</small>
      </h2>
      <p>
        <button class="mini" onClick={() => ws.openMap("all")}>
          全部の地図を 1 ページで見る ▸
        </button>{" "}
        <button class="mini" onClick={() => ws.openMap("join")}>
          全部つないだ 1 枚の地図 ▸
        </button>{" "}
        <button class="mini" onClick={() => ws.openMap("join-lite")}>
          起動の入口の線なし ▸
        </button>
      </p>
      {!ws.featureList ? (
        <p class="sub">読み込んでいます…</p>
      ) : (
        kinds.map((k) => (
          <>
            <h3>
              {k.kindLabel} <small class="sub">{k.kindDesc}</small>
            </h3>
            <div class="scroll">
              <table class="mtable">
                <thead>
                  <tr>
                    <th>機能</th>
                    <th>ファイル</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {list
                    .filter((f) => f.kind === k.kind)
                    .map((f) => (
                      <tr key={f.id}>
                        <td>
                          <b>{f.name}</b>
                        </td>
                        <td class="num">{f.files.length}</td>
                        <td>
                          <button class="mini" onClick={() => ws.openMap(f.id)}>
                            地図 ▸
                          </button>{" "}
                          <button class="mini" onClick={() => ws.setFeature(f.id)}>
                            ツリーで絞る
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </>
        ))
      )}
    </section>
  );
}
