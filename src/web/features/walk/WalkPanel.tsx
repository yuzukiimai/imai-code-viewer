// 左の欄の「たどる」: コードの入口（起動の入口）から、1 つずつ先へ進んで読む。
// - はじめに入口（index.ts・main.tsx など）を選ぶ
// - 今のファイルから進める先を出す: 登録する URL・画面 → 呼ぶ URL → 値として使うファイル（import の行の順）→ interface の実装。型だけ・道具はたたむ
// - 選ぶとそのファイルを開き、通った道（たどった段）に積む。前の段を押すと戻れる（その先は、別の所へ進んだときに消える）
// - 道はプロジェクトごとにブラウザに覚える
import { useEffect, useState } from "preact/hooks";
import type { FileSummary } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { useStored } from "../../lib/stored.ts";
import { FileIcon } from "../files/FileIcon.tsx";
import { useWorkspace } from "../workspace/context.ts";
import { nextSteps, type Next } from "./next-steps.ts";

type Step = { path: string; via?: string };
type Walk = { steps: Step[]; at: number };

const EMPTY: Walk = { steps: [], at: 0 };
const read = (raw: string | null): Walk => {
  try {
    const v = JSON.parse(raw ?? "") as Walk;
    return Array.isArray(v?.steps) ? { steps: v.steps.filter((s) => typeof s?.path === "string"), at: Math.max(0, Math.min(Number(v.at) || 0, v.steps.length - 1)) } : EMPTY;
  } catch {
    return EMPTY;
  }
};

const base = (p: string) => p.split("/").at(-1) ?? p;

export function WalkPanel({ current }: { current: string | null }) {
  const ws = useWorkspace();
  const [walk, setWalk] = useStored<Walk>(`icv.walk.${ws.id}`, read, (v) => JSON.stringify(v));
  const here = walk.steps[walk.at]?.path ?? null;
  const [sum, setSum] = useState<FileSummary | null>(null);
  const [showMore, setShowMore] = useState(false);

  useEffect(() => {
    setSum(null);
    if (!here) return;
    let alive = true;
    api.fileSummary(ws.id, here).then((s) => alive && setSum(s), () => alive && setSum(null));
    return () => {
      alive = false;
    };
  }, [ws.id, here, ws.filesVersion]);

  const starts = (ws.featureList ?? []).filter((f) => f.kind === "start");
  const open = (p: string, line?: number) => ws.openFile(p, line ? { start: line, end: line } : null);
  /** 今の段の先へ進む（今の段より先の道は捨てる） */
  const go = (n: Next) => {
    const steps = [...walk.steps.slice(0, walk.at + 1), { path: n.path, via: n.how }];
    setWalk({ steps, at: steps.length - 1 });
    open(n.path, n.line);
  };
  const begin = (p: string) => (setWalk({ steps: [{ path: p, via: "入口" }], at: 0 }), open(p));
  const jump = (i: number) => (setWalk({ ...walk, at: i }), open(walk.steps[i]!.path));

  // ---- 進める先 ----
  const { nexts, more } = here ? nextSteps(here, { starts, readers: ws.readers, sum, has: (p) => ws.fileSet.has(p) }) : { nexts: [], more: [] };

  const row = (n: Next, i: number) => {
    const visited = walk.steps.some((s) => s.path === n.path);
    const layer = ws.layout.layerOf(n.path);
    return (
      <button key={`${n.how}:${n.path}:${i}`} class={`walk-next ${visited ? "visited" : ""}`} title={`${n.path}${visited ? "（もう通った）" : ""}`} onClick={() => go(n)}>
        <span class="walk-how">{n.how}</span>
        <FileIcon path={n.path} />
        <span class="walk-name">
          {base(n.path)}
          {n.label && <small class="sub"> {n.label}</small>}
        </span>
        {layer?.arch && <span class={`flayertag ${layer.color}`}>{layer.arch.replace(/ 層$/, "")}</span>}
      </button>
    );
  };

  if (!walk.steps.length)
    return (
      <div class="walk">
        <p class="walk-lead">コードの入口から、1 つずつ先へ進んで読みます。どこから始めますか？</p>
        {!ws.featureList && <p class="sub">入口を探しています…</p>}
        {ws.featureList && !starts.length && <p class="sub">起動の入口（package.json の scripts・Dockerfile など）が見つかりませんでした。下から、今開いているファイルで始められます。</p>}
        {starts.map((f) => (
          <button key={f.id} class="walk-next" title={f.start?.hows.map((h) => h.label).join("\n")} onClick={() => begin(f.name)}>
            <span class="walk-how">入口</span>
            <FileIcon path={f.name} />
            <span class="walk-name">
              {f.name}
              {f.start?.hows[0] && <small class="sub"> {f.start.hows[0].label}</small>}
            </span>
          </button>
        ))}
        {current && (
          <button class="link walk-here" onClick={() => begin(current)}>
            今開いているファイル（{base(current)}）から始める
          </button>
        )}
      </div>
    );

  return (
    <div class="walk">
      <div class="walk-head">
        <b>たどった道</b>
        <span class="spacer" />
        <button class="link" disabled={walk.at === 0} onClick={() => jump(walk.at - 1)} title="1 つ前の段へ戻る">
          ← 戻る
        </button>
        <button class="link" onClick={() => setWalk(EMPTY)} title="道を消して、入口を選び直す">
          最初から
        </button>
      </div>
      <ol class="walk-trail">
        {walk.steps.map((s, i) => (
          <li key={i} class={`${i === walk.at ? "on" : ""} ${i > walk.at ? "ahead" : ""}`}>
            <button class="link" title={s.path} onClick={() => jump(i)}>
              <span class="walk-step">{i + 1}</span>
              <FileIcon path={s.path} />
              {base(s.path)}
            </button>
            {s.via && i > 0 && <small class="sub"> {s.via}</small>}
          </li>
        ))}
      </ol>
      {current && current !== here && (
        <p class="walk-off">
          <small class="sub">開いているのは {base(current)}（道の外）。</small>{" "}
          <button class="link" onClick={() => go({ path: current, how: "自分で開いた", label: "" })}>
            ここから続ける
          </button>
        </p>
      )}
      <p class="tree-sec">{here ? `${base(here)} から進む先` : ""}</p>
      {here && !sum && <p class="sub">読んでいます…</p>}
      {sum && !nexts.length && <p class="sub">ここから先へ進むファイルはありません（行き止まり）。「← 戻る」でほかの道へ。</p>}
      {nexts.map(row)}
      {more.length > 0 && (
        <>
          <button class="link walk-more" onClick={() => setShowMore(!showMore)}>
            {showMore ? "▾" : "▸"} 型だけ・道具（{more.length}）
          </button>
          {showMore && more.map(row)}
        </>
      )}
    </div>
  );
}
