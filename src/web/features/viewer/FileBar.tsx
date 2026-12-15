// コードの上の帯「このファイル」。初めて読む人が概要をつかむためのもの。
// コードから分かる事実だけを出す（Claude は使わない）。文字で見分けているので、外れることがある。
// - ひとことで: ファイルの先頭のコメント（無ければ、中心の export の上のコメント）
// - このファイルにあるもの: 関数・クラス・型など（クラスはメソッドも）
// - 使っているもの: import を「追う価値あり・型だけ・道具とライブラリ」に仕分ける
// - 使われている所・テスト・読み始める所・行数
// - 入口からの道: 入口（起動の入口・profile の entries）から今のファイルまで、使う側をさかのぼった道（近い順に 3 本まで）
// - 層のつながり: profile の layers の順に、近いファイル（使う側・使うもの）を並べる
// - 入口: 読み手（URL の一覧・テーブル・画面）から、このファイルが受ける URL・この service を呼ぶ URL・この画面の URL・呼んでいる URL・テーブル
// - データの流れ: import ではつながっていないが、同じ名前（イベント名・通知のチャンネル）で結ばれた送る側 → 受け取る側
// - 置き場所: profile.json の layers（無ければ本体のよくあるもの）でフォルダの役目を出す。ファイルのリンクの横にも層の名前
// - 関係図: このファイルを真ん中に、使う側（左）と使うもの（右）を矢印でつないだ図（押したときだけ描く）
import { useEffect, useRef, useState } from "preact/hooks";
import type { EntryPaths, FileSummary, SignalInfo, UsedFile } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { useStored } from "../../lib/stored.ts";
import { renderMermaidIn } from "../markdown/mermaid.ts";
import { useWorkspace } from "../workspace/context.ts";

/** その流れに関わるファイル（送る・受け取る書き方のある所と、送る側・受け取る側） */
export const signalFiles = (x: SignalInfo) => [...new Set([...x.senders, ...x.receivers, ...x.sends.map((s) => s.file), ...x.receives.map((s) => s.file)])];
/** そのファイルが送る側か・受け取る側か */
export const signalSides = (x: SignalInfo, path: string) => ({
  send: x.senders.includes(path) || x.sends.some((s) => s.file === path),
  recv: x.receivers.includes(path) || x.receives.some((s) => s.file === path),
});

export const isTestPath = (p: string) => /\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)(__tests__|tests?)\//.test(p);

/** ファイルの「このファイルは何か」を読む。ファイルが変わったら読み直す */
export function useFileSummary(path: string, enabled: boolean): FileSummary | null {
  const ws = useWorkspace();
  const [sum, setSum] = useState<FileSummary | null>(null);
  useEffect(() => {
    if (!enabled) return setSum(null);
    let alive = true;
    api
      .fileSummary(ws.id, path)
      .then((s) => alive && setSum(s))
      .catch(() => alive && setSum(null));
    return () => {
      alive = false;
    };
  }, [ws.id, path, enabled, ws.filesVersion]);
  return sum?.path === path ? sum : null;
}

const KIND_JA: Record<string, string> = { interface: "interface（型）" };
/** 種類の言葉の短い説明（帯の中で最初に出たときだけ添える） */
const KIND_GLOSS: Record<string, string> = {
  クラス: "new で作るオブジェクトの設計図",
  関数: "処理をまとめて名前を付けたもの",
  画面の部品: "画面の一部を描く関数（コンポーネント）",
  フック: "use で始まる、状態と画面をつなぐ関数",
  定数: "名前を付けた、入れ直さない値",
  変数: "名前を付けた、入れ直せる値",
  型: "値の形を表す名前。動くときには消える",
  interface: "持つべきプロパティとメソッドの一覧（型）",
  列挙型: "決まった値の一覧",
  メソッド: "クラスの中の関数",
  コンストラクター: "new したときに最初に動く",
  プロパティ: "オブジェクトが持つ値",
};

const flagKey = (k: string) => `icv.fileBar.${k}`;
const useFlag = (k: string, initial: boolean) =>
  useStored(
    flagKey(k),
    (raw) => (raw === null ? initial : raw === "1"),
    (v) => (v ? "1" : "0"),
  );

export function FileBar({ path, sum }: { path: string; sum: FileSummary | null }) {
  const ws = useWorkspace();
  const [open, setOpen] = useFlag("open", true);
  const [typeOpen, setTypeOpen] = useFlag("type", false);
  const [toolOpen, setToolOpen] = useFlag("tool", false);
  const [relOpen, setRelOpen] = useState(false);
  useEffect(() => setRelOpen(false), [path]);

  const isTest = isTestPath(path);
  const jump = (line: number, label: preact.ComponentChildren, f = path) => (
    <button class="mlink" onClick={() => ws.openFile(f, { start: line, end: line })}>
      {label}
    </button>
  );
  const fileLink = (f: string) => {
    const l = ws.layout.layerOf(f);
    return (
      <>
        <button class="mlink" title={f} onClick={() => ws.openFile(f)}>
          {ws.layout.shortPath(f)}
        </button>
        {l && l.name !== "リポジトリの直下" && (
          <span class="flayer" title={l.desc}>
            {l.name}
          </span>
        )}
      </>
    );
  };
  const glossed = new Set<string>();
  const kindLabel = (k: string) => {
    const g = KIND_GLOSS[k] && !glossed.has(k) ? `（${KIND_GLOSS[k]}）` : "";
    glossed.add(k);
    return (
      <>
        <span class="fkind">{KIND_JA[k] ?? k}</span>
        {g && <small>{g}</small>}
      </>
    );
  };
  const sec = (title: preact.ComponentChildren, body: preact.ComponentChildren) => (
    <div class="fsec">
      <div class="fst">{title}</div>
      {body}
    </div>
  );

  if (!sum) {
    return (
      <div class="file-bar">
        <div class="frow">
          <b class="fk">このファイル</b>
          <div class="ftext">
            <small>読み込んでいます…</small>
          </div>
        </div>
      </div>
    );
  }

  const short = (sum.comment.split("\n")[0] ?? "").slice(0, 120);
  const head = (
    <button class="fk-btn" aria-expanded={open} title={open ? "たたむ" : "開く"} onClick={() => setOpen(!open)}>
      <b class="fk">このファイル {open ? "▾" : "▸"}</b>
    </button>
  );
  if (!open) {
    return (
      <div class="file-bar closed">
        <div class="frow">
          {head}
          <div class="ftext one">
            {short || (sum.main ? `${KIND_JA[sum.main.kind] ?? sum.main.kind} ${sum.main.name}` : "")} <small>{sum.lines} 行</small>
          </div>
        </div>
      </div>
    );
  }

  const parts: preact.ComponentChildren[] = [];
  const layer = ws.layout.layerOf(path);
  const rule = ws.layout.fileRule(path);
  // 層（レイヤードアーキテクチャ）: どの範囲を受け持つファイルか。いちばん上に 1 行で
  if (!isTest && layer?.arch)
    parts.push(
      <div class="farch" title={layer.desc}>
        <span class={`flayertag ${layer.color}`}>{layer.arch}</span> <b>{layer.name}</b> <small>{layer.desc.split("。")[0]}。</small>
      </div>,
    );
  // 種類と、ひとことで
  if (!isTest && rule) parts.push(<div class="fkindline">{rule}</div>);
  if (isTest) {
    const body = sum.testOf[0];
    parts.push(
      <div>
        テスト。{body ? <>本体（{jump(1, body.split("/").at(-1), body)}）</> : "本体のコード"}がどう動くべきかを確かめている。使い方の実例として読むと分かりやすい。
      </div>,
    );
  }
  if (sum.comment) {
    const where = sum.commentOf === "file" ? "ファイルの先頭のコメント" : `「${sum.commentOf}」の上のコメント`;
    const lead = sum.commentOf && sum.commentOf !== "file" && sum.main && !isTest ? (
      <>
        {KIND_JA[sum.main.kind] ?? sum.main.kind} <code>{sum.main.name}</code> を定義している。{"\n"}
      </>
    ) : null;
    parts.push(
      sec(
        "ひとことで",
        <div class="fcomment">
          {lead}
          {sum.comment}{" "}
          <small>
            （{where}・{jump(sum.commentLine, `${sum.commentLine} 行目`)}）
          </small>
        </div>,
      ),
    );
  } else if (!isTest && sum.main) {
    parts.push(
      sec(
        "ひとことで",
        <div>
          {KIND_JA[sum.main.kind] ?? sum.main.kind} <code>{sum.main.name}</code> を定義している。<small>（説明のコメントは無い）</small>
        </div>,
      ),
    );
  } else if (!isTest && sum.kind === "ts" && !rule) {
    parts.push(<small>このファイルの説明は、コードの中に書かれていない。下の「このファイルにあるもの」と「使っているもの」から読み取るか、「学ぶ」の「ファイルの概要」で Claude に要約してもらえる。</small>);
  }

  // JS・TS 以外: 中身の目次
  if (sum.outline?.length) {
    const name = path.split("/").at(-1) ?? path;
    const label = /\.(md|markdown)$/i.test(name)
      ? "中身の見出し"
      : /^Dockerfile|\.dockerfile$/i.test(name)
        ? "イメージを作る段階（FROM）"
        : /\.(py|sh|bash|zsh)$/i.test(name)
          ? "中にある関数・クラス"
          : "いちばん外側のキー（設定の大きな区切り）";
    parts.push(
      sec(
        label,
        <ul class="flist">
          {sum.outline.map((o) => (
            <li key={o.line} style={{ marginLeft: `${o.depth * 14}px` }}>
              {jump(o.line, o.label)}
            </li>
          ))}
        </ul>,
      ),
    );
  }

  // 入口（受ける URL・この service を呼ぶ URL・画面・呼んでいる URL・テーブル）
  const entry = readerView(ws, path);
  if (entry) parts.push(sec("入口", entry));

  if (sum.kind === "ts") {
    // このファイルにあるもの
    const d = sum.decls ?? [];
    if (d.length) {
      parts.push(
        sec(
          `このファイルにあるもの（${d.length + (sum.moreDecls ?? 0)} 個）`,
          <>
            <ul class="flist">
              {d.map((x) => (
                <li key={`${x.line}-${x.name}`}>
                  {kindLabel(x.kind)} <code>{x.params != null ? `${x.name}(${x.params})` : x.name}</code>
                  {x.async && <small> async（時間のかかる処理を待つ）</small>}{" "}
                  {x.exported ? <span class="fexp" title="export している">ほかのファイルから使える</span> : <span class="fin">このファイルの中だけで使う</span>} {jump(x.line, `${x.line} 行目`)}
                  {!!(x.extends || x.implements?.length) && (
                    <div class="fcm">
                      {[x.extends ? `${x.extends} を受け継ぐ（extends）` : "", x.implements?.length ? `${x.implements.join("・")} の形を満たす（implements）` : ""].filter(Boolean).join("。")}
                    </div>
                  )}
                  {x.comment && <div class="fcm">{x.comment}</div>}
                  {!!x.members?.length && (
                    <ul class="flist">
                      {x.members.map((m) => (
                        <li key={`${m.line}-${m.name}`}>
                          {kindLabel(m.kind)} <code>{m.params != null ? `${m.name}(${m.params})` : m.name}</code>
                          {m.async && <small> async</small>}
                          {m.private && <span class="fin">クラスの中だけで使う</span>} {jump(m.line, `${m.line} 行目`)}
                          {m.comment && <div class="fcm">{m.comment}</div>}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
            {!!sum.moreDecls && <small>ほか {sum.moreDecls} 個</small>}
          </>,
        ),
      );
    }

    // 使っているもの
    const imports = importsView(sum, fileLink, typeOpen, setTypeOpen, toolOpen, setToolOpen);
    if (imports) parts.push(sec("使っているもの（import）", imports));
  }

  // 使われている所
  if (sum.kind === "ts" || sum.usedBy.length) {
    const byTest = sum.usedBy.filter(isTestPath);
    const byCode = sum.usedBy.filter((f) => !isTestPath(f));
    parts.push(
      sec(
        "使われている所（このファイルを import しているファイル）",
        sum.usedBy.length ? (
          <>
            {!!byCode.length && (
              <ul class="flist">
                {byCode.map((f) => (
                  <li key={f}>{fileLink(f)}</li>
                ))}
              </ul>
            )}
            {!!byTest.length && (
              <>
                <div>テスト:</div>
                <ul class="flist">
                  {byTest.map((f) => (
                    <li key={f}>{fileLink(f)}</li>
                  ))}
                </ul>
              </>
            )}
            {!!sum.moreUsedBy && <small>ほか {sum.moreUsedBy} ファイル</small>}
          </>
        ) : (
          <small>このファイルを import しているファイルは無い{/(^|\/)(index|main|app|server|cli|worker)\.[cm]?[jt]sx?$/.test(path) ? "（起動の入口や、自動で読み込まれるファイルのことが多い）" : ""}。</small>
        ),
      ),
    );
  }

  // テスト
  if (!isTest && sum.tests.length) {
    parts.push(
      sec(
        "テスト",
        <div>
          {sum.tests.map((f, i) => (
            <>
              {i > 0 && "・"}
              {fileLink(f)}
            </>
          ))}{" "}
          <small>（動き方の実例として読める）</small>
        </div>,
      ),
    );
  }

  // 読み始める所
  if (sum.kind === "ts") parts.push(sec("読み始める所", <div>{readingTip(sum, isTest, (ws.readers?.routes ?? []).filter((r) => r.file === path).map((r) => r.line))}</div>));
  parts.push(<small>{sum.lines} 行。文字の形から見分けているので、外れることがある。</small>);

  return (
    <div class="file-bar">
      <div class="frow">
        {head}
        <div class="ftext">{parts}</div>
      </div>
      <FeatureRow path={path} />
      <SignalRow path={path} />
      {sum.kind === "ts" && !isTest && <EntryRows path={path} />}
      {sum.kind === "ts" && (
        <div class="frow">
          <b class="fk dir">関係図</b>
          <div class="ftext">
            {relOpen ? (
              <RelGraph path={path} sum={sum} onClose={() => setRelOpen(false)} />
            ) : (
              <>
                <button class="mini" onClick={() => setRelOpen(true)}>
                  図を出す ▸
                </button>{" "}
                <small>このファイルを真ん中に、使う側（左）と使うもの（右）を矢印でつないだ図</small>
              </>
            )}
          </div>
        </div>
      )}
      {layer && (
        <div class="frow">
          <b class="fk dir">置き場所</b>
          <div class="ftext">
            {layer.dir && <code>{layer.dir}</code>}
            {layer.dir && " は "}
            <span class="dname">{layer.name}</span>。{layer.desc}
          </div>
        </div>
      )}
    </div>
  );
}

/** 帯の「データの流れ」の行: 送る側 → 書き方のある所 → 流れ → 書き方のある所 → 受け取る側 */
function SignalRow({ path }: { path: string }) {
  const ws = useWorkspace();
  const sigs = (ws.signals ?? []).filter((x) => signalFiles(x).includes(path));
  if (!sigs.length) return null;
  const MAX = 4;
  const arrow = <span class="larrow">→</span>;
  const go = (f: string, line = 1) =>
    f === path ? (
      <>
        <b>{f.split("/").at(-1)}</b>
        <span class="lcnow">いまここ</span>
      </>
    ) : (
      <button class="mlink" title={`${f}${line > 1 ? `:${line}` : ""}`} onClick={() => ws.openFile(f, line > 1 ? { start: line, end: line } : null)}>
        {f.split("/").at(-1)}
      </button>
    );
  const many = (list: { file: string; line?: number }[], max = 3) =>
    list.length ? (
      <>
        {list.slice(0, max).map((x, i) => (
          <>
            {i > 0 && "・"}
            {go(x.file, x.line)}
          </>
        ))}
        {list.length > max && <small> ほか {list.length - max} 個</small>}
      </>
    ) : (
      <small>（見つからない）</small>
    );
  // 送る側・受け取る側が、書き方のある所と同じなら、1 つにまとめる
  const same = (a: string[], b: { file: string }[]) => a.length === new Set(b.map((x) => x.file)).size && a.every((f) => b.some((x) => x.file === f));
  return (
    <div class="frow">
      <b class="fk dir">データの流れ</b>
      <div class="ftext">
        {sigs.slice(0, MAX).map((x) => (
          <div class="epath" key={x.id}>
            <small>送る</small> {same(x.senders, x.sends) ? many(x.sends) : <>{many(x.senders.map((file) => ({ file })))}{arrow}{many(x.sends)}</>}
            {arrow}
            <span class="sigtag" title={x.kindLabel}>
              {x.label}
            </span>
            {arrow}
            {same(x.receivers, x.receives) ? many(x.receives) : <>{many(x.receives)}{arrow}{many(x.receivers.map((file) => ({ file })))}</>} <small>受け取る</small>
          </div>
        ))}
        {sigs.length > MAX && <small>ほか {sigs.length - MAX} 個の流れ</small>}
        <small>import ではつながっていないが、同じ名前（イベント名・通知のチャンネルなど）で結ばれている。押すと、その書き方のある行へ移る（profile.json の signals で書き方を足せる）</small>
      </div>
    </div>
  );
}

/** 帯の「入口」の行: 読み手で読んだ URL・画面・テーブルのうち、このファイルにかかわるもの */
function readerView(ws: ReturnType<typeof useWorkspace>, path: string): preact.ComponentChildren | null {
  const rd = ws.readers;
  if (!rd) return null;
  const own = rd.routes.filter((r) => r.file === path);
  const bySvc = rd.routes.filter((r) => r.service?.path === path && r.file !== path);
  const screens = rd.screens.filter((s) => s.file === path);
  const calls = rd.calls[path] ?? [];
  const tables = rd.tables.filter((t) => t.file === path);
  if (!own.length && !bySvc.length && !screens.length && !calls.length && !tables.length) return null;
  const go = (f: string, line: number, label: preact.ComponentChildren, title = `${f}:${line}`) => (
    <button class="mlink" title={title} onClick={() => ws.openFile(f, line > 1 ? { start: line, end: line } : null)}>
      {label}
    </button>
  );
  const url = (r: (typeof rd.routes)[number]) => (
    <code>
      {r.method} {r.url}
      {r.kind && `（${r.kind}）`}
    </code>
  );
  const routeLine = (r: (typeof rd.routes)[number], showFile: boolean) => (
    <li key={`${r.method} ${r.url} ${r.file}`}>
      {go(r.file, r.line, url(r))} <small title={r.descFrom}>{r.desc}</small>
      {showFile && <small>（{r.file.split("/").at(-1)}）</small>}{" "}
      <button class="mini" title="この URL を叩くと、どの関数がどの順に動き、どのテーブルを読み書きするか" onClick={() => ws.openMap(`flow:${r.method} ${r.url}`)}>
        処理の流れ ▸
      </button>
    </li>
  );
  const MAX = 12;
  const list = <T,>(xs: T[], f: (x: T) => preact.ComponentChildren) => (
    <ul class="rdlist">
      {xs.slice(0, MAX).map(f)}
      {xs.length > MAX && (
        <li>
          <small>ほか {xs.length - MAX} 個</small>
        </li>
      )}
    </ul>
  );
  return (
      <div>
        {screens.map((s) => (
          <div key={s.url}>
            {s.layout ? "この画面の外枠" : "この画面の URL"}: <code>{s.url}</code> {s.comment && <small>{s.comment}</small>}
            {!s.layout && (
              <button class="mini" title="この画面の部品・フック・関数と、呼ぶ URL" onClick={() => ws.openMap(`flow:SCREEN ${s.url}`)}>
                画面の流れ ▸
              </button>
            )}
          </div>
        ))}
        {own.length > 0 && (
          <div>
            このファイルが受ける URL（{own.length}）:
            {list(own, (r) => routeLine(r, false))}
          </div>
        )}
        {bySvc.length > 0 && (
          <div>
            この service を呼ぶ URL:
            {list(bySvc, (r) => routeLine(r, true))}
          </div>
        )}
        {calls.length > 0 && (
          <div>
            呼んでいる URL:
            {list(calls, (c) => {
              const r = rd.routes.find((x) => x.method === c.method && x.url === c.url);
              return r ? routeLine(r, true) : <li>{`${c.method} ${c.url}`}</li>;
            })}
          </div>
        )}
        {tables.length > 0 && (
          <div>
            このファイルのテーブル:{" "}
            {tables.map((t, i) => (
              <>
                {i > 0 && "・"}
                {go(t.file, t.line, <code>{t.name}</code>, `${t.comment || t.name}（列 ${t.columns.length} 個）`)}
              </>
            ))}
          </div>
        )}
        <small>URL は Hono・Express、画面は TanStack Router・Next.js、テーブルは Drizzle・Prisma の書き方から読む（profile.json の readers で決められる）。押すと定義の行へ</small>
      </div>
  );
}

/** 帯の「入口からの道」と「層のつながり」の行 */
function EntryRows({ path }: { path: string }) {
  const ws = useWorkspace();
  const [r, setR] = useState<EntryPaths | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let alive = true;
    setR(null);
    setErr("");
    api
      .entryPaths(ws.id, path)
      .then((x) => alive && setR(x))
      .catch((e) => alive && setErr((e as Error).message));
    return () => {
      alive = false;
    };
  }, [ws.id, path, ws.filesVersion]);
  const short = (f: string) => f.split("/").at(-1) ?? f;
  const go = (f: string, line: number, label: preact.ComponentChildren, title = f) => (
    <button class="mlink" title={title} onClick={() => ws.openFile(f, line > 1 ? { start: line, end: line } : null)}>
      {label}
    </button>
  );
  const arrow = <span class="larrow">→</span>;
  // その入口のファイルが受ける URL を、呼んでいる画面（URL の前に出す。3 つまで）
  const screensOf = (file: string) => {
    const rd = ws.readers;
    if (!rd) return [];
    const urls = new Set(rd.routes.filter((x) => x.file === file).map((x) => `${x.method} ${x.url}`));
    const out: { url: string; file: string }[] = [];
    for (const s of rd.screens) if (!s.layout && (rd.calls[s.file] ?? []).some((c) => urls.has(`${c.method} ${c.url}`))) out.push(s);
    return out.slice(0, 3);
  };
  // URL を受けるファイルを登録している所（app.ts の .route("/x", …)）。「app.ts で登録」のリンク
  const mountLink = (file: string) => {
    const m = ws.readers?.mounts?.find((x) => x.file === file);
    return m ? (
      <small> {go(m.at, m.line, `${short(m.at)} で登録`, `${m.at}:${m.line}（.route("${m.prefix}", …) でこのルートをつないでいる）`)}</small>
    ) : null;
  };
  // 道の段（入口 → 今のファイル）
  const stepsView = (steps: EntryPaths["paths"][number]["steps"]) =>
    steps.map((st, i) => (
      <>
        {i > 0 && arrow}
        {st.via === "type" && <small title="前の段は、このファイルを型としてだけ使っている">型だけ:</small>}
        {st.via === "impl" && <small title="上の interface を実装したクラス">実装:</small>}
        {i === steps.length - 1 ? <b>{short(st.path)}</b> : go(st.path, 1, short(st.path))}
        {st.calls.map((c) =>
          go(st.path, c.line, <code class="efn">{c.name}{c.call ? "()" : ""}</code>, `${st.path}:${c.line}（${c.name}。前の段から${c.call ? "呼んでいる" : "値として使っている"}）`),
        )}
        {i === steps.length - 1 && <span class="lcnow">いまここ</span>}
      </>
    ));
  const hows = (e: EntryPaths["paths"][number]["entry"]) =>
    e.hows.length ? (
      <>
        {e.hows.slice(0, 3).map((h, i) => (
          <>
            {i > 0 && "・"}
            {go(h.file, h.line, h.label, `${h.file}:${h.line}`)}
          </>
        ))}
        {e.hows.length > 3 && <small> ほか {e.hows.length - 3} 個</small>}
      </>
    ) : (
      <small>{e.kindLabel}</small>
    );
  return (
    <>
      <div class="frow">
        <b class="fk dir">入口からの道</b>
        <div class="ftext">
          {err ? (
            <small>入口からの道を読めませんでした: {err}</small>
          ) : !r ? (
            <small>読み込んでいます…</small>
          ) : (
            <>
              {r.entry && (
                <div>
                  <small>このファイルが入口（{r.entry.kindLabel}）。</small> {hows(r.entry)}
                  {r.entry.kind === "api" && mountLink(path)}
                </div>
              )}
              {r.paths.map((p) => (
                <>
                  <div class="epath" key={p.entry.path}>
                    {p.entry.kind === "api" &&
                      screensOf(p.entry.path).map((s) => (
                        <>
                          {go(s.file, 1, `画面 ${s.url}`, `${s.file}（この URL を呼んでいる画面）`)}
                          {arrow}
                        </>
                      ))}
                    {hows(p.entry)}
                    {p.entry.kind === "api" && mountLink(p.entry.path)}
                    {arrow}
                    {stepsView(p.steps)}
                  </div>
                  {/* 同じ入口からの別の道（たたんでおく） */}
                  {!!p.alts?.length && (
                    <details class="ealts">
                      <summary>同じ入口からの別の道（{p.alts.length} 本）</summary>
                      {p.alts.map((a) => (
                        <div class="epath ealt">{stepsView(a)}</div>
                      ))}
                    </details>
                  )}
                </>
              ))}
              {!r.entry && !r.paths.length && (
                <small>
                  {/(^|\/)lib\//.test(path)
                    ? "共通の道具（lib/）。いろいろな所から使うので、入口まではさかのぼらない。どこで使っているかは、名前を右クリックして「参照を検索」で見られる。"
                    : /(^|\/)testing\//.test(path)
                      ? "テストのための道具。テストの中でだけ使う。"
                      : "入口までたどれない。どこからも使われていない（テストの中でだけ使うものも含む）。"}
                </small>
              )}
              {(r.entry || r.paths.length > 0) && (
                <small>
                  {r.paths.length
                    ? `使う側を、入口までさかのぼった道（近い順）。${r.paths.some((p) => p.alts?.length) ? "同じ入口から別のファイルを通って届く道があれば、「別の道」に出す（近い順に 2 本まで）。" : ""}押すとその段へ、名前を押すと前の段が使っている所の定義へ移る。`
                    : ""}
                  入口は package.json の scripts・Dockerfile・compose・シェル・new Worker から探す（profile.json の entries でも足せる）。
                </small>
              )}
            </>
          )}
        </div>
      </div>
      {!!r?.layerChain.length && (
        <div class="frow">
          <b class="fk dir">層のつながり</b>
          <div class="ftext">
            <div class="lchain">
              {r.layerChain.map((c, i) => (
                <>
                  {i > 0 && <span class="larrow">→</span>}
                  <div class={`lcol ${c.here ? "on" : ""}`} title={c.desc}>
                    <span class={`flayertag ${c.color}`}>{c.name}</span>
                    <ul>
                      {c.here && (
                        <li>
                          <b>{short(path)}</b>
                          <span class="lcnow">いまここ</span>
                          {r.hereRole && <small> {r.hereRole}</small>}
                        </li>
                      )}
                      {c.items.slice(0, 5).map((it) => (
                        <li key={it.path}>
                          {go(it.path, 1, short(it.path), `${it.path}（${it.dir === "up" ? "このファイルを使う側" : "このファイルが使うもの"}）`)}
                          {it.role && <small> {it.role}</small>}
                        </li>
                      ))}
                      {!c.here && !c.items.length && (
                        <li>
                          <small>—</small>
                        </li>
                      )}
                      {c.items.length > 5 && (
                        <li>
                          <small>ほか {c.items.length - 5} 個</small>
                        </li>
                      )}
                    </ul>
                  </div>
                </>
              ))}
            </div>
            <small>
              profile.json の layers の順（左ほど先）。import と「interface ⇄ 実装」を 4 段までたどった、近いファイル。押すとそのファイルへ移る。
              {!!r.assembly?.length && (
                <>
                  どの部品をどこへ渡すかは{" "}
                  {r.assembly.map((f, i) => (
                    <>
                      {i > 0 && "・"}
                      {go(f, 1, short(f))}
                    </>
                  ))}{" "}
                  で組み立てている。
                </>
              )}
            </small>
          </div>
        </div>
      )}
    </>
  );
}

/** 帯の「機能」の行: 絞っている機能の読む順の何番目か（前へ・次へ）と、このファイルが入っている機能 */
function FeatureRow({ path }: { path: string }) {
  const ws = useWorkspace();
  const list = ws.featureList;
  if (!list?.length) return null;
  const mine = list.filter((f) => f.files.includes(path));
  const order = ws.feature?.order.filter((o) => ws.fileSet.has(o.path)) ?? [];
  const i = order.findIndex((o) => o.path === path);
  const MAX = 8;
  const short = (p: string) => p.split("/").at(-1) ?? p;
  return (
    <div class="frow">
      <b class="fk dir">機能</b>
      <div class="ftext">
        {i >= 0 && (
          <div>
            いま絞っている <small>{ws.feature!.kindLabel}</small> <b>{ws.feature!.name}</b> の読む順{" "}
            <b>
              {i + 1} / {order.length}
            </b>{" "}
            <small>（{order[i]!.sec}）</small>{" "}
            {order[i - 1] && (
              <button class="mini" title={order[i - 1]!.path} onClick={() => ws.openFile(order[i - 1]!.path)}>
                ← {short(order[i - 1]!.path)}
              </button>
            )}{" "}
            {order[i + 1] && (
              <button class="mini" title={order[i + 1]!.path} onClick={() => ws.openFile(order[i + 1]!.path)}>
                {short(order[i + 1]!.path)} →
              </button>
            )}
          </div>
        )}
        {mine.length ? (
          <div>
            このファイルが入っている機能:{" "}
            {mine.slice(0, MAX).map((f, k) => (
              <>
                {k > 0 && " · "}
                <button class={`mlink ${ws.feature?.id === f.id ? "on" : ""}`} title="ツリーをこの機能のファイルだけにする" onClick={() => ws.setFeature(f.id)}>
                  <small>{f.kindLabel}</small> {f.name}
                </button>
              </>
            ))}
            {mine.length > MAX && <small> ほか {mine.length - MAX} 個</small>}
          </div>
        ) : (
          <small>どの機能にも入っていない（共通の道具・テストの道具や、組み立て役からだけ使うファイルなど）</small>
        )}
      </div>
    </div>
  );
}

/** 「使っているもの」を 3 つに仕分けて出す。追う価値ありは開いたまま、型だけと道具はたたむ */
function importsView(
  sum: FileSummary,
  fileLink: (f: string) => preact.ComponentChildren,
  typeOpen: boolean,
  setTypeOpen: (v: boolean) => void,
  toolOpen: boolean,
  setToolOpen: (v: boolean) => void,
) {
  const libs = sum.uses?.libs ?? [];
  const files = sum.uses?.files ?? [];
  const of = (g: UsedFile["group"]) => files.filter((f) => f.group === g);
  const follow = of("follow");
  const type = of("type");
  const tool = of("tool");
  if (!files.length && !libs.length) return null;
  const names = (f: UsedFile) => {
    const tn = new Set(f.typeNames);
    const parts = new Set(f.parts ?? []);
    const val = f.names.filter((n) => !tn.has(n) || parts.has(n));
    const ty = f.names.filter((n) => tn.has(n) && !parts.has(n));
    return (
      <>
        {!!val.length && (
          <>
            {" "}
            <small>から</small>{" "}
            {val.map((n, i) => (
              <>
                {i > 0 && "・"}
                <code class="vn">{n}</code>
                {parts.has(n) && <small>（受け取ってメソッドを呼ぶ部品）</small>}
              </>
            ))}
          </>
        )}
        {!!ty.length && (
          <small>
            {val.length ? "、型だけ " : " から 型だけ "}
            {ty.join("・")}
          </small>
        )}
      </>
    );
  };
  const fileItems = (list: UsedFile[]) =>
    list.map((f) => (
      <li key={f.path}>
        {fileLink(f.path)}
        {f.names.length ? names(f) : f.group === "follow" ? <small>（中身を読み込むだけ・まとめて export し直す）</small> : null}
      </li>
    ));
  return (
    <>
      {!!follow.length && (
        <div class="imp follow">
          <div class="ih">追う価値あり（{follow.length}）</div>
          <small>このファイルの中で呼んでいる・new している、リポジトリの中のファイル。処理を追うなら、ここから開く</small>
          <ul class="flist">{fileItems(follow)}</ul>
        </div>
      )}
      {!!type.length && (
        <details class="imp type" open={typeOpen} onToggle={(e) => setTypeOpen((e.currentTarget as HTMLDetailsElement).open)}>
          <summary>
            <span class="ih">型だけ（{type.length}）</span> <small>値の形を決めるだけで、動くときには消える。先に読まなくてよい</small>
          </summary>
          <ul class="flist">{fileItems(type)}</ul>
        </details>
      )}
      {!!(tool.length || libs.length) && (
        <details class="imp tool" open={toolOpen} onToggle={(e) => setToolOpen((e.currentTarget as HTMLDetailsElement).open)}>
          <summary>
            <span class="ih">道具・ライブラリ（{tool.length + libs.length}）</span> <small>lib・utils などの道具と、外から入れたライブラリ。名前から役目が分かれば十分</small>
          </summary>
          <ul class="flist">
            {fileItems(tool)}
            {libs.map((l) => (
              <li key={l.name}>
                <code>{l.name}</code>
                {l.desc && ` … ${l.desc}`}
                {!!l.names.length && <small>（{l.names.join("・")}）</small>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

/** どこから読むとよいか（コードの形から決める） */
function readingTip(sum: FileSummary, isTest: boolean, routeLines: number[] = []): string {
  if (isTest) return "describe・it・test の文（何を確かめるか）を先に読む。そのあと、その中で本体をどう呼び、何を期待しているか（assert・expect）を見る。";
  // URL を受けるファイルは、ルートの定義から
  if (routeLines.length) return `URL ごとのルートの定義（${Math.min(...routeLines)} 行目〜）から。URL ごとに、入力をどう確かめ、どの service を呼び、何を返すかを見る。`;
  const d = sum.decls ?? [];
  const main = d.find((x) => x.name === sum.main?.name) ?? d.find((x) => x.exported && x.kind === "クラス") ?? null;
  if (main?.kind === "クラス") {
    const ex = main.members?.find((m) => m.name === "execute");
    if (ex) return `クラス ${main.name} の execute メソッド（${ex.line} 行目）から。これが仕事の手順の本体。コンストラクターの引数を見ると、何を使って仕事をするかが分かる。`;
    const pub = (main.members ?? []).filter((m) => m.kind === "メソッド" && !m.private).map((m) => m.name);
    return `クラス ${main.name} のコンストラクター（受け取る部品）を見てから、外から呼ばれるメソッド（${pub.join("・") || "public のもの"}）を順に読む。`;
  }
  const comp = d.find((x) => x.kind === "画面の部品" && x.exported) ?? d.find((x) => x.kind === "画面の部品");
  if (comp) return `画面の部品 ${comp.name}（${comp.line} 行目）の return の中（画面の形）から。そのあと、上のほうで用意している値（フックの呼び出しなど）を見る。`;
  const hook = d.find((x) => x.kind === "フック" && x.exported);
  if (hook) return `フック ${hook.name}（${hook.line} 行目）が最後に return するもの（使う側が受け取る値）から。そのあと、それをどう作っているかを上から読む。`;
  const fn = (main && main.kind !== "型" && main.kind !== "interface" ? main : null) ?? d.find((x) => x.exported && (x.kind === "関数" || x.kind === "クラス"));
  if (fn) return `export している ${fn.name}（${fn.line} 行目）から。ほかのファイルが使うのはここ。このファイルの中だけで使うものは、そこから呼ばれたときに読めばよい。`;
  if (d.length && d.every((x) => ["型", "interface", "定数", "列挙型"].includes(x.kind))) return "型と定数の定義だけのファイル。名前と、その上のコメントを上から順に読む。";
  return "上から順に読む。";
}

// ---- 関係図 ----

/** mermaid の箱・矢印の文字。" < > & # は図の文法や HTML として読まれるので、mermaid のエンティティにする */
const mm = (s: string) => s.replace(/[#"<>&]/g, (c) => ({ "#": "#35;", '"': "#quot;", "<": "#lt;", ">": "#gt;", "&": "#amp;" })[c]!);
const REL_MAX = { users: 10, follow: 12, type: 8, impls: 6 };

/** 関係図の mermaid の文字と、箱の id → ファイル */
export function relGraph(path: string, sum: FileSummary, short: (p: string) => string = (p) => p, signals: SignalInfo[] = []): { src: string; nodes: Record<string, string> } {
  const nodes: Record<string, string> = {};
  const lines = ["flowchart LR"];
  let n = 0;
  const where = (f: string) => short(f).split("/").slice(0, -1).join("/");
  const box = (f: string, cls: string) => {
    const id = `n${++n}`;
    nodes[id] = f;
    lines.push(`  ${id}["${mm(f.split("/").at(-1) ?? f)}<br/><small>${mm(where(f))}</small>"]:::${cls}`);
    return id;
  };
  const extra = (text: string, cls: string) => {
    const id = `x${++n}`;
    lines.push(`  ${id}["${text}"]:::${cls}`);
    return id;
  };
  const c = box(path, "here");
  // 左: 使う側（テストはまとめる）
  const users = sum.usedBy.filter((f) => !isTestPath(f));
  const tests = sum.usedBy.filter(isTestPath);
  for (const f of users.slice(0, REL_MAX.users)) lines.push(`  ${box(f, "user")} --> ${c}`);
  const hidden = Math.max(0, users.length - REL_MAX.users);
  if (hidden + sum.moreUsedBy > 0) lines.push(`  ${extra(mm(`ほか ${hidden + sum.moreUsedBy} ファイル${sum.moreUsedBy ? "（テストを含む）" : ""}`), "more")} --> ${c}`);
  if (tests.length) lines.push(`  ${extra(mm(`テスト ${tests.length} 個`), "more")} -.-> ${c}`);
  for (const f of sum.ifaceOf.slice(0, REL_MAX.impls)) lines.push(`  ${box(f, "impl")} -. 実装 .-> ${c}`);
  // 右: 使うもの
  const files = sum.uses?.files ?? [];
  const follow = files.filter((f) => f.group === "follow");
  const type = files.filter((f) => f.group === "type");
  const tool = [...files.filter((f) => f.group === "tool").map((f) => f.path.split("/").at(-1) ?? f.path), ...(sum.uses?.libs ?? []).map((l) => l.name)];
  for (const f of follow.slice(0, REL_MAX.follow)) lines.push(`  ${c} --> ${box(f.path, "follow")}`);
  if (follow.length > REL_MAX.follow) lines.push(`  ${c} --> ${extra(mm(`ほか ${follow.length - REL_MAX.follow} ファイル`), "more")}`);
  for (const f of type.slice(0, REL_MAX.type)) lines.push(`  ${c} -. 型だけ .-> ${box(f.path, "type")}`);
  if (type.length > REL_MAX.type) lines.push(`  ${c} -.-> ${extra(mm(`型だけ ほか ${type.length - REL_MAX.type} ファイル`), "more")}`);
  if (tool.length) lines.push(`  ${c} -.-> ${extra(`${mm(`道具・ライブラリ ${tool.length} 個`)}<br/><small>${mm(tool.slice(0, 4).join("・"))}${tool.length > 4 ? "…" : ""}</small>`, "tool")}`);
  for (const f of sum.impls.slice(0, REL_MAX.impls)) lines.push(`  ${c} -. 実装 .-> ${box(f, "impl")}`);
  // データの流れ（import の外のつながり）: 送るなら右に受け取る側、受け取るなら左に送る側を、水色の点線で
  for (const x of signals.filter((y) => signalFiles(y).includes(path)).slice(0, 4)) {
    const { send, recv } = signalSides(x, path);
    const other = (fs: string[]) => [...new Set(fs)].filter((f) => f !== path).slice(0, 3);
    if (send) for (const f of other([...x.receives.map((r) => r.file), ...x.receivers])) lines.push(`  ${c} -.->|"${mm(x.name)}"| ${box(f, "sig")}`);
    if (recv) for (const f of other([...x.sends.map((r) => r.file), ...x.senders])) lines.push(`  ${box(f, "sig")} -.->|"${mm(x.name)}"| ${c}`);
  }
  lines.push(
    "  classDef sig fill:#21222c,stroke:#8be9fd,stroke-dasharray:4 3,color:#8be9fd",
    "  classDef here fill:#ff79c6,stroke:#ff79c6,color:#282a36",
    "  classDef user fill:#21222c,stroke:#8be9fd,color:#f8f8f2",
    "  classDef follow fill:#21222c,stroke:#50fa7b,color:#f8f8f2",
    "  classDef type fill:#21222c,stroke:#6272a4,stroke-dasharray:4 3,color:#a6accd",
    "  classDef tool fill:#21222c,stroke:#ffb86c,color:#ffb86c",
    "  classDef impl fill:#21222c,stroke:#bd93f9,stroke-dasharray:4 3,color:#f8f8f2",
    "  classDef more fill:#21222c,stroke:#6272a4,color:#a6accd",
  );
  return { src: lines.join("\n"), nodes };
}

function RelGraph({ path, sum, onClose }: { path: string; sum: FileSummary; onClose: () => void }) {
  const ws = useWorkspace();
  const ref = useRef<HTMLDivElement>(null);
  const { src, nodes } = relGraph(path, sum, ws.layout.shortPath, ws.signals ?? []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.removeAttribute("data-state");
    renderMermaidIn(el.parentElement!);
  }, [src]);
  // 箱を押すと、そのファイルへ。mermaid の箱の id は「…-flowchart-n3-0」の形
  const onClick = (e: MouseEvent) => {
    const g = (e.target as Element).closest("g.node");
    const id = g?.id.match(/flowchart-(n\d+)-\d+$/)?.[1];
    const f = id && nodes[id];
    if (f && f !== path) ws.openFile(f);
  };
  return (
    <div class="rel-graph">
      <div class="rel-head">
        <small>左: このファイルを使う側。右: このファイルが使うもの（緑の実線は追う価値あり、灰の点線は型だけ、橙は道具・ライブラリ）。紫の点線は interface と実装。水色の点線はデータの流れ（矢印の上が名前）。箱を押すとそのファイルへ移る</small>
        <button class="link" onClick={onClose}>
          図を閉じる
        </button>
      </div>
      <div key={src} ref={ref} class="mermaid-block" data-src={src} onClick={onClick} />
    </div>
  );
}
