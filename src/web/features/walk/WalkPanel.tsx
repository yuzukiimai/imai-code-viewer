// 左の欄の「たどる」: コードの入口（起動の入口）から、1 つずつ先へ進んで読む。
// - はじめに入口（index.ts・main.tsx など）を選ぶ
// - 今のファイルから進める先を、呼ぶ順（使っている行の順）に出す（サーバーの code/walk.ts）。
//   「12 行目」を押すと今のファイルのその行へ。進むと行き先の定義の行を開く。型だけ・道具はたたむ
// - たどった道は木で覚える（分かれ道で別の先へ進むと枝が増える）。段を押すとその段へ戻る。
//   木はツリーのように線（├ └ │）でつなぐ。1 つのファイルから先へ何本も分かれても、どれがどこから来たか分かるように
// - 「次の分かれ道へ」: 今の段から根の方へさかのぼり、まだ行っていない先のある段から、その先へ進む
// - 先へ進むと、離れたファイルに「読んだ」の印を付ける
// - 「Claude に道案内」: たどった道と進める先を渡し、このファイルの役目と、次に読むものを聞く（今のファイルへの質問になる）
// - 機能でたどる: 「web 側」（ツリーの「機能で絞る」と同じ。選ぶとツリーも絞る）と「api 側」（routes/・services/・workers/ などのフォルダ。
//   ツリーは絞らない）を切り替えて選ぶ。はじめに、その機能の入口から選べる。進める先は、機能の中のものを先に、
//   機能の外のものはたたむ。「次の分かれ道へ」も機能の中を先に探す
// - 起動の入口も、選んでいる側のパッケージ（package.json のあるフォルダ。その側の機能の入口があるもの）のものを出し、ほかはたたむ
// - 上の帯の ‹ ›（戻る・進む）で道の上のファイルへ移ると、今の段もそこへ合わせる（道の外なら「ここから続ける」）
// - 開き方はツリーと同じ: 1 回のクリックは仮のタブ（斜めの字。次に開くと入れ替わる）、ダブルクリックでタブを残す
// - 道はプロジェクトごとにブラウザに覚える
import { useEffect, useState } from "preact/hooks";
import { START_SEC } from "../../../shared/feature-map.ts";
import type { FeatureInfo, WalkNext, WalkResult } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { focusCard } from "../../lib/focus-card.ts";
import { useStored } from "../../lib/stored.ts";
import { FileIcon } from "../files/FileIcon.tsx";
import { useJobModel } from "../learn/ModelSelect.tsx";
import { useWorkspace } from "../workspace/context.ts";
import { PIN_EVENT } from "../workspace/panes.ts";

/** 道の段。parent: 前の段（根は null） */
type Node = { path: string; via?: string; parent: number | null };
type Walk = { nodes: Node[]; at: number };

const EMPTY: Walk = { nodes: [], at: 0 };
const read = (raw: string | null): Walk => {
  try {
    const v = JSON.parse(raw ?? "") as Walk & { steps?: { path: string; via?: string }[] };
    // 前の形（1 本の列）も読む
    if (Array.isArray(v?.steps)) return { nodes: v.steps.map((s, i) => ({ path: s.path, via: s.via, parent: i ? i - 1 : null })), at: Math.max(0, Math.min(Number(v.at) || 0, v.steps.length - 1)) };
    if (!Array.isArray(v?.nodes)) return EMPTY;
    const nodes = v.nodes.filter((n) => typeof n?.path === "string");
    return { nodes, at: Math.max(0, Math.min(Number(v.at) || 0, nodes.length - 1)) };
  } catch {
    return EMPTY;
  }
};

const base = (p: string) => p.split("/").at(-1) ?? p;
/** ダブルクリック: 開いたタブを残す（ふつうのタブと同じ。1 回のクリックは仮のタブ（斜めの字）で入れ替わる） */
const pin = (p: string) => dispatchEvent(new CustomEvent(PIN_EVENT, { detail: p }));

/** 進める先の覚え（プロジェクトとファイルごと。ファイルが変わったら捨てる） */
const cache = new Map<string, WalkResult>();
let cacheVersion = -1;

export function WalkPanel({ current }: { current: string | null }) {
  const ws = useWorkspace();
  const [walk, setWalk] = useStored<Walk>(`icv.walk.${ws.id}`, read, (v) => JSON.stringify(v));
  const [model] = useJobModel();
  const node = walk.nodes[walk.at];
  const here = node?.path ?? null;
  const [res, setRes] = useState<WalkResult | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [showOut, setShowOut] = useState(false);
  const [msg, setMsg] = useState("");
  const [asking, setAsking] = useState(false);

  if (cacheVersion !== ws.filesVersion) (cache.clear(), (cacheVersion = ws.filesVersion));
  const load = async (p: string): Promise<WalkResult> => {
    const k = `${ws.id}|${p}`;
    const hit = cache.get(k);
    if (hit) return hit;
    const r = await api.walk(ws.id, p);
    cache.set(k, r);
    return r;
  };

  useEffect(() => {
    setRes(null);
    setMsg("");
    if (!here) return;
    let alive = true;
    load(here).then((r) => alive && setRes(r), (e) => alive && setMsg((e as Error).message));
    return () => {
      alive = false;
    };
  }, [ws.id, here, ws.filesVersion]);

  const starts = (ws.featureList ?? []).filter((f) => f.kind === "start");
  /** 絞っている機能のファイル（絞っていなければ null） */
  // たどる機能: 「web 側」（ツリーの「機能で絞る」と同じ一覧）と「api 側」（routes/・services/・workers/ などのフォルダ。ここだけで使う）を切り替える。
  // web 側で選ぶとツリーも絞る。api 側はツリーを絞らない（共通のものまで入って大きいため）
  const [side, setSide] = useStored<"web" | "api">(`icv.walkSide.${ws.id}`, (v) => (v === "api" ? "api" : "web"), String);
  const [apiFeat, setApiFeat] = useStored<string>(`icv.walkApiFeature.${ws.id}`, (v) => v ?? "", String);
  const [apiList, setApiList] = useState<FeatureInfo[] | null>(null);
  useEffect(() => {
    // 起動の入口を側で分けるのにも使うので、はじめの画面では web 側でも読む
    if (side !== "api" && walk.nodes.length) return;
    let alive = true;
    api.apiFeatures(ws.id).then((l) => alive && setApiList(l), () => alive && setApiList([]));
    return () => {
      alive = false;
    };
  }, [side, ws.id, ws.filesVersion, walk.nodes.length > 0]);
  const feat = side === "api" ? (apiList?.find((f) => f.id === apiFeat) ?? null) : ws.feature;
  const inFeat = (p: string) => !feat || feat.files.includes(p);
  const featStarts = feat ? feat.order.filter((o) => o.sec === START_SEC).map((o) => o.path) : [];
  const features = side === "api" ? (apiList ?? []) : (ws.featureList ?? []).filter((f) => f.kind === "feature" || f.kind === "screen");
  // 起動の入口を、選んでいる側（web 側・api 側）のパッケージ（package.json のあるフォルダ）のものと、ほかに分ける
  const pkgDirs = ws.files.filter((p) => /(^|\/)package\.json$/.test(p)).map((p) => p.slice(0, p.lastIndexOf("/") + 1)).sort((a, b) => b.length - a.length);
  const pkgOf = (f: string) => pkgDirs.find((d) => f.startsWith(d)) ?? "";
  const entryPkgs = (fs: { order: { path: string; sec: string }[] }[]) => new Set(fs.flatMap((f) => f.order.filter((o) => o.sec === START_SEC).map((o) => pkgOf(o.path))));
  const sidePkgs = side === "api" ? entryPkgs(apiList ?? []) : entryPkgs((ws.featureList ?? []).filter((f) => f.kind === "feature" || f.kind === "screen"));
  const onSide = (p: string) => !sidePkgs.size || sidePkgs.has(pkgOf(p));
  const sideStarts = starts.filter((f) => onSide(f.name));
  const otherStarts = starts.filter((f) => !onSide(f.name));
  const [showOtherStarts, setShowOtherStarts] = useState(false);
  const pickFeat = (id: string) => (side === "api" ? setApiFeat(id) : ws.setFeature(id || null));
  const open = (p: string, line?: number) => ws.openFile(p, line ? { start: line, end: line } : null);
  /** 離れるファイルに読んだ印 */
  const markRead = (p: string | null) => {
    if (p && !ws.reads[p]) api.setRead(ws.id, p, true).catch(() => {});
  };
  const childrenOf = (i: number) => walk.nodes.map((n, j) => ({ n, j })).filter((x) => x.n.parent === i);
  /** 段 from から n へ進む（もう同じ先へ行っていれば、その段へ戻るだけ） */
  const goFrom = (from: number, n: WalkNext) => {
    // ダブルクリックの 2 回目など、今の段と同じファイルなら開くだけ
    if (walk.nodes[from]?.path === n.path) return open(n.path, n.line);
    markRead(walk.nodes[from]?.path ?? null);
    const old = childrenOf(from).find((x) => x.n.path === n.path);
    if (old) {
      setWalk({ ...walk, at: old.j });
    } else {
      const nodes = [...walk.nodes, { path: n.path, via: n.label ? `${n.how}（${n.label}）` : n.how, parent: from }];
      setWalk({ nodes, at: nodes.length - 1 });
    }
    open(n.path, n.line);
  };
  const begin = (p: string) => (setWalk({ nodes: [{ path: p, via: "入口", parent: null }], at: 0 }), open(p));
  const jump = (i: number) => (setWalk({ ...walk, at: i }), open(walk.nodes[i]!.path));
  const visited = new Set(walk.nodes.map((n) => n.path));
  // 上の帯の ‹ ›（ブラウザの戻る・進む）などで、道の上のファイルへ移ったら、今の段もそこへ合わせる。
  // 同じファイルが何段もあれば、今の段の前の段（根の方）→ 今の段の先 → ほかの順に探す
  useEffect(() => {
    if (!current || current === here || !walk.nodes.length) return;
    const up: number[] = [];
    for (let i: number | null = walk.nodes[walk.at]?.parent ?? null; i !== null; i = walk.nodes[i]!.parent) up.push(i);
    const down = walk.nodes.map((n, j) => ({ n, j })).filter((x) => x.n.parent === walk.at).map((x) => x.j);
    const all = walk.nodes.map((_, j) => j);
    const hit = [...up, ...down, ...all].find((j) => walk.nodes[j]!.path === current);
    if (hit !== undefined) setWalk({ ...walk, at: hit });
  }, [current]);

  /** 今の段から根の方へさかのぼり、まだ行っていない先へ */
  const nextBranch = async () => {
    setMsg("");
    for (let i: number | null = walk.at; i !== null; i = walk.nodes[i]!.parent) {
      const r = await load(walk.nodes[i]!.path).catch(() => null);
      const n = r?.nexts.find((x) => !visited.has(x.path) && inFeat(x.path));
      if (n) return goFrom(i, n);
    }
    // 機能の中に無ければ、機能の外も
    if (feat)
      for (let i: number | null = walk.at; i !== null; i = walk.nodes[i]!.parent) {
        const r = await load(walk.nodes[i]!.path).catch(() => null);
        const n = r?.nexts.find((x) => !visited.has(x.path));
        if (n) return goFrom(i, n);
      }
    setMsg("まだ行っていない分かれ道はありません。");
  };

  /** Claude に道案内を頼む（今のファイルへの質問） */
  const askGuide = async () => {
    if (!here || !res) return;
    setAsking(true);
    const trail: string[] = [];
    for (let i: number | null = walk.at; i !== null; i = walk.nodes[i]!.parent) trail.unshift(walk.nodes[i]!.path);
    const q = [
      "コードを入口から 1 つずつたどって読んでいます。",
      "",
      "たどってきた道:",
      ...trail.map((p, i) => `${i + 1}. ${p}${p === here ? "（今ここ）" : ""}`),
      "",
      "ここから進める先（呼ぶ順）:",
      ...res.nexts.map((n) => `- ${n.how}: ${n.path}${n.label ? `（${n.label}）` : ""}${n.at ? `・${n.at} 行目で使う` : ""}`),
      "",
      "1. このファイルが、たどってきた流れの中で何をしているかを、短く説明してください。",
      "2. 次に読むとよいものを、理由と一緒に 1〜3 個おすすめしてください（進める先から選ぶ）。",
    ].join("\n");
    try {
      const t = await api.ask(ws.id, { question: q, path: here, ...(model ? { model } : {}) });
      focusCard(t.id);
    } catch (e) {
      setMsg(`頼めませんでした: ${(e as Error).message}`);
    } finally {
      setAsking(false);
    }
  };

  const row = (n: WalkNext, i: number) => {
    const went = visited.has(n.path);
    const layer = ws.layout.layerOf(n.path);
    return (
      <div key={`${n.how}:${n.path}:${i}`} class={`walk-next ${went ? "visited" : ""}`}>
        <button class="walk-go" title={`${n.path}${n.line ? `（${n.line} 行目を開く）` : ""}${went ? "・もう通った" : ""}`} onClick={() => goFrom(walk.at, n)} onDblClick={() => pin(n.path)}>
          <span class="walk-how">{n.how}</span>
          <FileIcon path={n.path} />
          <span class="walk-name">
            {base(n.path)}
            {n.label && <small class="sub"> {n.label}</small>}
          </span>
          {layer?.arch && (
            <span class={`flayertag tree-arch ${layer.color}`} title={`${layer.name}: ${layer.desc}`}>
              {layer.arch.replace(/ 層$/, "")}
            </span>
          )}
        </button>
        {n.at && here && (
          <button class="link walk-at" title="今のファイルで使っている行へ" onClick={() => open(here, n.at)}>
            {n.at}行目
          </button>
        )}
      </div>
    );
  };

  const startRow = (f: FeatureInfo) => (
    <div key={f.id} class="walk-next">
      <button class="walk-go" title={f.start?.hows.map((h) => h.label).join("\n")} onClick={() => begin(f.name)} onDblClick={() => pin(f.name)}>
        <span class="walk-how">入口</span>
        <FileIcon path={f.name} />
        <span class="walk-name">
          {f.name}
          {f.start?.hows[0] && <small class="sub"> {f.start.hows[0].label}</small>}
        </span>
      </button>
    </div>
  );

  if (!walk.nodes.length)
    return (
      <div class="walk">
        <p class="walk-lead">コードの入口から、1 つずつ先へ進んで読みます。どこから始めますか？</p>
        <div class="walk-feat">
          <span class="sub">機能でたどる </span>
          <span class="walk-side" role="group" aria-label="機能の側">
            <button class="toggle" aria-pressed={side === "web"} onClick={() => setSide("web")} title="web 側の機能（features/ のフォルダ・画面）。選ぶとツリーも絞る">
              web 側
            </button>
            <button class="toggle" aria-pressed={side === "api"} onClick={() => setSide("api")} title="API・裏の処理の側の機能（routes/・services/・workers/ などのフォルダ）。ツリーは絞らない">
              api 側
            </button>
          </span>
          <label>
            <select value={feat?.id ?? ""} onChange={(e) => pickFeat(e.currentTarget.value)} title={side === "api" ? "API・裏の処理の機能を選ぶ（ツリーは絞らない）" : "機能を選ぶと、ツリーもその機能で絞る"}>
              <option value="">{side === "api" && !apiList ? "読み込んでいます…" : "（機能を選ばない）"}</option>
              {features.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.kind === "screen" ? `画面 ${f.name}` : f.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {feat && (
          <>
            <p class="tree-sec">「{feat.name}」の入口</p>
            {!featStarts.length && <p class="sub">この機能の入口が見つかりませんでした。下の起動の入口か、今開いているファイルから始めてください。</p>}
            {featStarts.map((p) => (
              <div key={p} class="walk-next">
                <button class="walk-go" title={p} onClick={() => begin(p)} onDblClick={() => pin(p)}>
                  <span class="walk-how">機能の入口</span>
                  <FileIcon path={p} />
                  <span class="walk-name">
                    {base(p)}
                    <small class="sub"> {p.split("/").slice(-3, -1).join("/")}</small>
                  </span>
                </button>
              </div>
            ))}
            <p class="tree-sec">起動の入口</p>
          </>
        )}
        {!ws.featureList && <p class="sub">入口を探しています…</p>}
        {ws.featureList && !starts.length && <p class="sub">起動の入口（package.json の scripts・Dockerfile など）が見つかりませんでした。下から、今開いているファイルで始められます。</p>}
        {sideStarts.map(startRow)}
        {otherStarts.length > 0 && (
          <>
            <button class="link walk-more" onClick={() => setShowOtherStarts(!showOtherStarts)} title={`${side === "api" ? "api 側" : "web 側"}のパッケージの外の入口（インフラ・ほかの道具など）`}>
              {showOtherStarts ? "▾" : "▸"} ほかの入口（{otherStarts.length}）
            </button>
            {showOtherStarts && otherStarts.map(startRow)}
          </>
        )}
        {current && (
          <button class="link walk-here" onClick={() => begin(current)}>
            今開いているファイル（{base(current)}）から始める
          </button>
        )}
      </div>
    );

  // 道の木（深さ優先の順に、字下げして並べる）
  // guides: 上の段ごとに、その段の線をこの行も下へ続けるか（その段にまだ後の兄弟があるか）。last: 兄弟の中で最後か
  const tree: { i: number; depth: number; guides: boolean[]; last: boolean }[] = [];
  const visit = (i: number, depth: number, guides: boolean[], last: boolean) => {
    tree.push({ i, depth, guides, last });
    const cs = childrenOf(i);
    cs.forEach((c, k) => visit(c.j, depth + 1, depth > 0 ? [...guides, !last] : [], k === cs.length - 1));
  };
  walk.nodes.forEach((n, i) => n.parent === null && visit(i, 0, [], true));
  const onPath = new Set<number>();
  for (let i: number | null = walk.at; i !== null; i = walk.nodes[i]!.parent) onPath.add(i);
  const left = (i: number) => {
    const r = cache.get(`${ws.id}|${walk.nodes[i]!.path}`);
    return r ? r.nexts.filter((x) => !visited.has(x.path) && inFeat(x.path)).length : null;
  };

  return (
    <div class="walk">
      <div class="walk-head">
        <b>たどった道</b>
        <span class="spacer" />
        <button class="link" disabled={node?.parent == null} onClick={() => node?.parent != null && jump(node.parent)} title="1 つ前の段へ戻る">
          ← 戻る
        </button>
        <button class="link" onClick={nextBranch} title="まだ行っていない先のある段まで戻って、その先へ進む">
          次の分かれ道へ
        </button>
        <button class="link" onClick={() => setWalk(EMPTY)} title="道を消して、入口を選び直す">
          最初から
        </button>
      </div>
      <ol class="walk-trail">
        {tree.map(({ i, depth, guides, last }) => {
          const n = walk.nodes[i]!;
          const rest = left(i);
          const layer = ws.layout.layerOf(n.path);
          return (
            <li key={i} class={`${i === walk.at ? "on" : ""} ${onPath.has(i) ? "path" : ""}`}>
              {/* 木の線。上の段の │ と、この行の ├（後に兄弟がある）か └（最後） */}
              {guides.map((g, k) => (
                <span key={k} class={`walk-guide ${g ? "line" : ""}`} aria-hidden="true" />
              ))}
              {depth > 0 && <span class={`walk-guide branch ${last ? "last" : ""}`} aria-hidden="true" />}
              <input
                type="checkbox"
                class="read-check"
                checked={!!ws.reads[n.path]}
                title={ws.reads[n.path] ? "読んだ印を外す" : "読んだ印を付ける"}
                onChange={(e) => api.setRead(ws.id, n.path, e.currentTarget.checked).catch(() => {})}
              />
              <button class={`link ${ws.reads[n.path] ? "read" : ""}`} title={`${n.path}${n.via ? `\n${n.via}` : ""}`} onClick={() => jump(i)} onDblClick={() => pin(n.path)}>
                <FileIcon path={n.path} />
                {base(n.path)}
              </button>
              {layer?.arch && (
                <span class={`flayertag tree-arch ${layer.color}`} title={`${layer.name}: ${layer.desc}`}>
                  {layer.arch.replace(/ 層$/, "")}
                </span>
              )}
              {rest ? <small class="walk-left" title="まだ行っていない進める先">残り {rest}</small> : null}
            </li>
          );
        })}
      </ol>
      {current && current !== here && (
        <p class="walk-off">
          <small class="sub">開いているのは {base(current)}（道の外）。</small>{" "}
          <button class="link" onClick={() => goFrom(walk.at, { path: current, how: "自分で開いた", label: "" })}>
            ここから続ける
          </button>
        </p>
      )}
      <div class="walk-sec">
        <span class="tree-sec">{here ? `${base(here)} から進む先（呼ぶ順）` : ""}</span>
        <span class="spacer" />
        <button class="link" disabled={!res || asking} onClick={askGuide} title="たどった道と進める先を渡して、このファイルの役目と、次に読むものを Claude に聞く（このファイルへの質問になる）">
          {asking ? "頼んでいます…" : "Claude に道案内"}
        </button>
      </div>
      {msg && <p class="sub">{msg}</p>}
      {here && !res && !msg && <p class="sub">読んでいます…</p>}
      {res && !res.nexts.length && <p class="sub">ここから先へ進むファイルはありません（行き止まり）。「次の分かれ道へ」でほかの道へ。</p>}
      {feat && (
        <p class="sub walk-featnote">
          {side === "api" ? "api 側の" : ""}機能「{feat.name}」の中を先に出しています。{" "}
          <button class="link" onClick={() => pickFeat("")} title="機能の中・外を分けずに出す">
            機能をやめる
          </button>
        </p>
      )}
      {res?.nexts.filter((n) => inFeat(n.path)).map(row)}
      {res && feat && res.nexts.some((n) => !inFeat(n.path)) && (
        <>
          <button class="link walk-more" onClick={() => setShowOut(!showOut)}>
            {showOut ? "▾" : "▸"} 機能の外（{res.nexts.filter((n) => !inFeat(n.path)).length}）
          </button>
          {showOut && res.nexts.filter((n) => !inFeat(n.path)).map(row)}
        </>
      )}
      {res && res.more.length > 0 && (
        <>
          <button class="link walk-more" onClick={() => setShowMore(!showMore)}>
            {showMore ? "▾" : "▸"} 型だけ・道具（{res.more.length}）
          </button>
          {showMore && res.more.map(row)}
        </>
      )}
    </div>
  );
}
