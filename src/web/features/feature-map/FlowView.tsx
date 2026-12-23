// 処理の流れのページ。?map=flow:GET /users か ?map=flow:SCREEN /users で開く。
// - 上から下へ、呼ばれる順に並べる（字下げは「その中で呼んでいる・置いている」）
// - 主な流れ: 置き場所（層）をまたぐ所と、テーブル・サーバー・データの流れに触る所だけ（shared/flow.ts の mainFlow）。全部: 呼んでいる関数をすべて
// - コードを続けて読む: 主な流れの関数の中身を、呼ばれる順に上から並べる（次を呼ぶ行に「→ ③」）
// - コードツアーにする: 今の表示の順で、ツアーを作って保存し、すぐ再生する（AI は使わない）
// - ブランチ・PR を見ているときは、その変更で変わった関数に印を付ける
// - たどるのはサーバー（server/lsp/flow.ts。言語サーバーを使う）
import { createContext } from "preact";
import { useContext, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { circled, countSteps, flowTotals, flowTourSteps, mainFlow, readSteps, stepChanged } from "../../../shared/flow.ts";
import type { FlowResult, FlowStep } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { highlight } from "../../lib/highlight.ts";
import { esc } from "../../lib/html.ts";
import { linkTerms } from "../../lib/term-links.ts";
import { useStored } from "../../lib/stored.ts";
import { useWorkspace } from "../workspace/context.ts";

type Mode = "main" | "all" | "read";
/** 変わった関数（"path:line" → 足した・変えた） */
const ChangedCtx = createContext<Map<string, "added" | "modified">>(new Map());
const keyOf = (s: FlowStep) => `${s.path}:${s.line}`;

const WHERE: Record<string, string> = { param: "URL の中", query: "URL の ? の後ろ", json: "本文（JSON）", form: "本文（フォーム）", header: "ヘッダー", cookie: "Cookie" };

export function FlowView({ start }: { start: string }) {
  const ws = useWorkspace();
  const [res, setRes] = useState<FlowResult | null>(null);
  const [mode, setMode] = useStored<Mode>("icv.flowMode", (v) => (v === "all" || v === "read" ? v : "main"));
  const [tourWait, setTourWait] = useState<string | null>(null);
  const [tourErr, setTourErr] = useState("");
  const changed = useChangedSteps(res?.root ?? null);
  // 関数のコメントの中の言葉を、前提知識・用語集へのリンクにする（.fcm は innerHTML で入れている）
  const view = useRef<HTMLDivElement>(null);
  useEffect(() => {
    for (const el of view.current?.querySelectorAll<HTMLElement>(".fcm") ?? []) linkTerms(el, ws.termIndex);
  });
  // 作ったツアーが一覧に届いたら再生する
  useEffect(() => {
    if (tourWait && ws.tours.some((t) => t.id === tourWait)) {
      ws.playTour({ id: tourWait, step: 0 });
      setTourWait(null);
    }
  }, [tourWait, ws.tours]);
  useEffect(() => {
    let alive = true;
    // 同じ流れを読み直す間は、前のものを出しておく（消すと、読んでいた所から上に戻ってしまう）
    setRes((r) => (r?.start === start ? r : null));
    api
      .flow(ws.id, start)
      .then((r) => alive && setRes(r))
      .catch((e: Error) => alive && setRes({ start, root: null, error: e.message }));
    return () => {
      alive = false;
    };
  }, [ws.id, start, ws.filesVersion]);
  if (!res) return <p class="sub">たどっています…（はじめは言語サーバーが読み込むので、数秒かかります）</p>;
  const layerName = (p: string) => ws.layout.layerOf(p)?.name ?? "";
  const tree = res.root && (mode === "all" ? res.root : mainFlow(res.root, layerName)[0]!);
  const makeTour = () => {
    if (!tree) return;
    setTourErr("");
    const what = mode === "all" ? "全部" : "主な流れ";
    const title = res.screen ? `画面 ${res.screen.url} の流れ` : `${res.route!.method} ${res.route!.url} の処理の流れ`;
    const overview = res.screen
      ? `${res.screen.comment}\n\nこの画面の入口から、置いている部品・呼んでいる関数の順にたどります（${what}）。`
      : `${res.route!.desc}\n\nこの URL を叩いたときに動く関数を、呼ばれる順にたどります（${what}）。`;
    api
      .saveBuiltTour(ws.id, { topic: `処理の流れ: ${res.start}（${what}）`, title, overview: overview.trim(), steps: flowTourSteps(tree, layerName) })
      .then((t) => setTourWait(t.id))
      .catch((e: Error) => setTourErr(e.message));
  };
  const tot = res.root ? flowTotals(res.root) : null;
  const r = res.route;
  const sc = res.screen;
  return (
    <div class="flowview" ref={view}>
      {r && (
        <>
          <h2>
            <span class={`meth m-${r.method.toLowerCase()}`}>{r.method}</span> <code>{r.url}</code> {r.kind && <span class="mkind">{r.kind}</span>}
            <small>処理の流れ</small>
          </h2>
          <p>{r.desc}</p>
        </>
      )}
      {sc && (
        <>
          <h2>
            <span class="meth m-get">画面</span> <code>{sc.url}</code>
            <small>画面の流れ</small>
          </h2>
          {sc.comment && <p>{sc.comment}</p>}
        </>
      )}
      {res.error && <p class="error">たどれませんでした: {res.error}</p>}
      {(r || sc) && (
        <div class="fsum">
          <div>
            <b>入口</b>{" "}
            <button class="mlink" onClick={() => ws.openFile((r ?? sc)!.file, r ? { start: r.line, end: r.line } : null)}>
              {ws.layout.shortPath((r ?? sc)!.file)}
              {r ? `:${r.line}` : ""}
            </button>
          </div>
          {!!r?.inputs?.length && (
            <div>
              <b>受け取る入力</b>（まず形を確かめ、合わなければ 400 で返す）: {r.inputs.map((i) => `${WHERE[i.where] ?? i.where} ${i.schema}`).join("・")}
            </div>
          )}
          {!!r?.statuses?.length && (
            <div>
              <b>返す状態</b>: {r.statuses.join("・")}
            </div>
          )}
          {tot && r && (
            <div>
              <b>読み書きするテーブル</b>: {tot.db.length ? tot.db.map((d) => `${d.op} ${d.table || "（SQL）"}`).join("・") : "この流れの中では、テーブルを読み書きしていない（見つけられる書き方の範囲で）"}
            </div>
          )}
          {tot && sc && (
            <div>
              <b>呼ぶ URL</b>（画面からサーバーへ送るリクエスト）:{" "}
              {tot.apis.length
                ? tot.apis.map((a) => (
                    <span class="fapi">
                      <code>
                        {a.method} {a.url}
                      </code>
                      {a.route && (
                        <button class="mini" onClick={() => ws.openMap(`flow:${a.route}`)}>
                          サーバーの処理の流れ ▸
                        </button>
                      )}
                    </span>
                  ))
                : "この流れの中では、サーバーを呼んでいない（見つけられる書き方の範囲で）"}
            </div>
          )}
          {!!tot?.signals.length && (
            <div>
              <b>データの流れ</b>: {tot.signals.map((s) => `${s.side === "send" ? "送る" : "受け取る"} ${s.label}`).join("・")}
            </div>
          )}
        </div>
      )}
      {tree && (
        <>
          <div class="fbar2">
            <span class="seg">
              <button class={`mini ${mode === "main" ? "on" : ""}`} title="置き場所（層）をまたぐ所と、テーブル・サーバー・データの流れに触る所だけ" onClick={() => setMode("main")}>
                主な流れ
              </button>
              <button class={`mini ${mode === "all" ? "on" : ""}`} title="呼んでいる関数をすべて" onClick={() => setMode("all")}>
                全部
              </button>
              <button class={`mini ${mode === "read" ? "on" : ""}`} title="主な流れの関数の中身（コード）を、呼ばれる順に上から並べる。ファイルを移らずに読める" onClick={() => setMode("read")}>
                コードを続けて読む
              </button>
            </span>
            <button class="mini" title="上から順に、コードを 1 つずつ見ていく（今の表示の順。ツアーの一覧にも残る）" onClick={makeTour}>
              コードツアーにする
            </button>
            <small class="sub">{countSteps(tree)} 個の関数</small>
            {tourErr && <small class="error">{tourErr}</small>}
          </div>
          {changed.size > 0 && <p class="fchgnote">印の付いた関数（{changed.size} 個）は、今見ている変更（ブランチ・PR）で変わっています。</p>}
          <p class="hint" hidden={mode === "read"}>
            上から下へ、呼ばれる順に並べています（字下げは「その中で呼んでいる・置いている」の意味）。左の札は置き場所（層）。コードから言語サーバーでたどったもので、実行はしていません（if
            の分かれ道のどちらも出ます）。フォルダの外（ライブラリ）とテストはたどりません。
          </p>
          <ChangedCtx.Provider value={changed}>
            {mode === "read" ? (
              <FlowRead tree={tree} />
            ) : (
              <ol class="ftree froot">
                <FlowNode s={tree} />
              </ol>
            )}
          </ChangedCtx.Provider>
        </>
      )}
    </div>
  );
}

/** 変更（ブランチ・PR）で変わった関数。変わったファイルの差分を読み、関数の行の範囲に変わった行があるか */
function useChangedSteps(root: FlowStep | null): Map<string, "added" | "modified"> {
  const ws = useWorkspace();
  const [out, setOut] = useState(new Map<string, "added" | "modified">());
  useEffect(() => {
    if (!root || !ws.changedFiles.size) return setOut(new Map());
    const steps: FlowStep[] = [];
    const walk = (s: FlowStep) => (steps.push(s), s.children.forEach(walk));
    walk(root);
    const paths = [...new Set(steps.map((s) => s.path))].filter((p) => ws.changedFiles.has(p));
    let alive = true;
    Promise.all(paths.map((p) => api.fileDiff(ws.id, p).catch(() => null))).then((diffs) => {
      if (!alive) return;
      const m = new Map<string, "added" | "modified">();
      for (const d of diffs) if (d) for (const s of steps) if (s.path === d.path && stepChanged(s, d)) m.set(keyOf(s), d.status === "added" ? "added" : "modified");
      setOut(m);
    });
    return () => {
      alive = false;
    };
  }, [root, ws.changedFiles, ws.id]);
  return out;
}

function ChangedTag({ s }: { s: FlowStep }) {
  const c = useContext(ChangedCtx).get(keyOf(s));
  return c ? (
    <span class="fchg" title="この関数の中に、今見ている変更（ブランチ・PR）で変わった行がある">
      {c === "added" ? "この変更で追加" : "この変更で変更"}
    </span>
  ) : null;
}

/** コードを続けて読む */
const READ_MAX_LINES = 60;
function FlowRead({ tree }: { tree: FlowStep }) {
  const ws = useWorkspace();
  const steps = useMemo(() => readSteps(tree), [tree]);
  const [texts, setTexts] = useState<Record<string, string[] | null>>({});
  useEffect(() => {
    let alive = true;
    const paths = [...new Set(steps.map((x) => x.s.path))];
    Promise.all(paths.map(async (p) => [p, await api.file(ws.id, p).then((f) => ("text" in f ? f.text.split("\n") : null)).catch(() => null)] as const)).then(
      (xs) => alive && setTexts(Object.fromEntries(xs)),
    );
    return () => {
      alive = false;
    };
  }, [steps, ws.id, ws.filesVersion]);
  const jump = (n: number) => document.getElementById(`fr-${n}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  if (!Object.keys(texts).length) return <p class="sub">コードを読み込んでいます…</p>;
  return (
    <>
      <p class="hint">
        主な流れの関数の中身を、呼ばれる順に上から並べています。上から下へ読むと、1 つの処理を、ファイルを移らずに追えます。光っている行で次の関数を呼んでいて、右の「→ ②」を押すとそこへ移ります。字下げは「その中で呼んでいる」の意味。
        {steps.length >= 40 && " 長いので、最初の 40 個までにしています。"}
      </p>
      {steps.map((x) => {
        const s = x.s;
        const layer = ws.layout.layerOf(s.path);
        const parent = x.parent ? steps[x.parent - 1] : null;
        const head = (
          <div class="frhead">
            <span class="frnum">{circled(x.num)}</span>
            <span class={`flayertag ${layer?.color ?? "other"}`}>{layer?.name.replace(/（.*$/, "") || "その他"}</span> <b>{s.name}</b> <ChangedTag s={s} />{" "}
            <button class="mlink" title="ファイルで開く" onClick={() => ws.openFile(s.path, { start: s.line, end: s.endLine })}>
              {ws.layout.shortPath(s.path)}:{s.line}
            </button>
            {parent && s.callLine && (
              <small class="frfrom">
                <button class="mlink" onClick={() => jump(parent.num)}>
                  {circled(parent.num)}
                </button>{" "}
                の {s.callLine} 行目から
              </small>
            )}
          </div>
        );
        const notes = [s.role, s.via && `${s.via} を通して呼んでいる。ここは、それを実装したものの中身`, s.choice && `実装が ${s.choice} 通りある`].filter(Boolean);
        const style = { marginLeft: `${Math.min(x.depth, 6) * 14}px` };
        if (x.sameAs !== null)
          return (
            <section class="frstep again" id={`fr-${x.num}`} style={style}>
              {head}
              <div class="fnote">
                {x.sameAs ? (
                  <>
                    上の{" "}
                    <button class="mlink" onClick={() => jump(x.sameAs!)}>
                      {circled(x.sameAs)}
                    </button>{" "}
                    と同じ関数（中は省略）
                  </>
                ) : (
                  "上で出たものと同じ関数（中は省略）"
                )}
              </div>
            </section>
          );
        const lines = texts[s.path];
        const end = Math.min(s.endLine, s.line + READ_MAX_LINES - 1, lines?.length ?? 0);
        const hl = lines ? highlight(lines.slice(s.line - 1, end).join("\n"), s.path) : [];
        const kids = steps.filter((y) => y.parent === x.num && y.s.callLine);
        return (
          <section class="frstep" id={`fr-${x.num}`} style={style}>
            {head}
            {s.comment && <div class="fcm" dangerouslySetInnerHTML={{ __html: esc(s.comment) }} />}
            {notes.map((n) => (
              <div class="fnote">{n}</div>
            ))}
            {!lines ? (
              <p class="sub">コードを読めませんでした。</p>
            ) : (
              <div class="frcode">
                {hl.map((h, i) => {
                  const ln = s.line + i;
                  const calls = kids.filter((k) => k.s.callLine === ln);
                  const dbs = s.db.filter((d) => d.line === ln);
                  return (
                    <div class={`frl ${calls.length || dbs.length ? "hit" : ""}`}>
                      <span class="frln">{ln}</span>
                      <span class="frsrc" dangerouslySetInnerHTML={{ __html: h || " " }} />
                      {calls.map((k) => (
                        <button class="frcall" title={`${k.s.name} へ`} onClick={() => jump(k.num)}>
                          → {circled(k.num)} {k.s.name.split(".").at(-1)}
                        </button>
                      ))}
                      {dbs.map((d) => (
                        <span class="fdb">
                          {d.op} {d.table}
                        </span>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
            {lines && s.endLine > end && (
              <small class="sub">
                …続き {s.endLine - end} 行は{" "}
                <button class="mlink" onClick={() => ws.openFile(s.path, { start: end + 1, end: s.endLine })}>
                  ファイルで見る
                </button>
              </small>
            )}
          </section>
        );
      })}
    </>
  );
}

function FlowNode({ s }: { s: FlowStep }) {
  const ws = useWorkspace();
  const layer = ws.layout.layerOf(s.path);
  const notes: string[] = [];
  if (s.via) notes.push(`${s.via} を通して呼んでいる。実際に動くのは、それを実装したこれ（どれを渡すかは、組み立てる所が決める）`);
  if (s.choice) notes.push(`実装が ${s.choice} 通りある。どれが動くかは、設定や状況で決まる`);
  if (s.again) notes.push("上で出たものと同じ（ここでは中を省略）");
  if (s.cut) notes.push("この先も呼び出しが続く（長いので省略）");
  return (
    <li>
      <div class={`fnode ${s.again ? "again" : ""}`}>
        {s.role && <div class="frole">{s.role}</div>}
        <span class={`flayertag ${layer?.color ?? "other"}`} title={layer?.desc ?? ""}>
          {layer?.name.replace(/（.*$/, "") || "その他"}
        </span>{" "}
        <b>{s.name}</b> <ChangedTag s={s} />
        {s.async && (
          <small class="sub" title="時間のかかる処理（DB や通信）を await で待つ">
            {" "}
            async
          </small>
        )}{" "}
        <button class="mlink" onClick={() => ws.openFile(s.path, { start: s.line, end: s.endLine })}>
          {ws.layout.shortPath(s.path)}:{s.line}
        </button>
        {s.db.map((d) => (
          <span class="fdb" title={`${d.line} 行目`}>
            テーブル: {d.op} {d.table && <code>{d.table}</code>}
          </span>
        ))}
        {s.apis.map((a) => (
          <span class="fapi" title={`${a.line} 行目`}>
            サーバーを呼ぶ:{" "}
            <code>
              {a.method} {a.url}
            </code>
            {a.route && (
              <button class="mini" onClick={() => ws.openMap(`flow:${a.route}`)}>
                処理の流れ ▸
              </button>
            )}
          </span>
        ))}
        {s.signals.map((x) => (
          <span class="fsig" title={`${x.line} 行目`}>
            {x.side === "send" ? "送る" : "受け取る"}: {x.label}
          </span>
        ))}
        {s.comment && <div class="fcm" dangerouslySetInnerHTML={{ __html: esc(s.comment) }} />}
        {notes.map((n) => (
          <div class="fnote">{n}</div>
        ))}
      </div>
      {s.children.length > 0 && (
        <ol class="ftree">
          {s.children.map((c) => (
            <FlowNode s={c} />
          ))}
        </ol>
      )}
    </li>
  );
}
