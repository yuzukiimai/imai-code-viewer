// 機能の地図のページ。コードの所に開く（URL の ?map=）。
// - 1 つの機能の地図: 区切りの箱・つながり・HTTP・テーブル・データの流れと相手の機能。下に読む順
// - all: 全部の機能の地図を、種類ごとに並べる（目次付き）
// - join・join-lite: 全部の機能を 1 枚につないだ地図（join-lite は、起動の入口から出る import の線を省く）
// - overview: 全体の地図のページ（Overview.tsx）
// - flow:GET /users・flow:SCREEN /users: 処理の流れ・画面の流れ（FlowView.tsx）
// 地図のもと（ファイルどうしのつながりなど）はサーバーから読み、mermaid の文字は shared/feature-map.ts で作る。
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { featureMapSrc, joinMapSrc, type MapInput } from "../../../shared/feature-map.ts";
import type { FeatureInfo, MapData } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { useStored } from "../../lib/stored.ts";
import { useWorkspace } from "../workspace/context.ts";
import { FlowView } from "./FlowView.tsx";
import { Overview } from "./Overview.tsx";
import { ZoomFig } from "./ZoomFig.tsx";

function useMapInput(): { inp: MapInput | null; error: string } {
  const ws = useWorkspace();
  const [data, setData] = useState<MapData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    api
      .mapData(ws.id)
      .then((d) => alive && (setData(d), setError("")))
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [ws.id, ws.filesVersion]);
  const inp = useMemo((): MapInput | null => {
    if (!data || !ws.featureList) return null;
    return {
      features: ws.featureList,
      data,
      readers: ws.readers,
      signals: ws.signals ?? [],
      colorOf: (sec, files) => (sec === "入口" || sec.startsWith("起動の流れ") ? "entry" : sec === "入口から使う" || sec === "起動が使うもの" ? "start" : (ws.layout.layerOf(files[0] ?? "")?.color ?? "other")),
      changed: new Set([...ws.changedFiles.values()].filter((f) => f.status !== "deleted").map((f) => f.path)),
      archOf: (_sec, files) => ws.layout.layerOf(files[0] ?? "")?.arch,
      frameOf: (file) => ws.layout.packageOf(file),
    };
  }, [data, ws.featureList, ws.readers, ws.signals, ws.layout, ws.changedFiles]);
  return { inp, error };
}

export function MapView({ which }: { which: string }) {
  if (which === "overview")
    return (
      <div class="map-view" data-pq-page="map" data-pq-ref={which}>
        <Overview />
      </div>
    );
  if (which.startsWith("flow:"))
    return (
      <div class="map-view" data-pq-page="map" data-pq-ref={which}>
        <FlowView start={which.slice(5)} />
      </div>
    );
  return <FeatureMaps which={which} />;
}

function FeatureMaps({ which }: { which: string }) {
  const ws = useWorkspace();
  const { inp, error } = useMapInput();
  const body = (() => {
    if (error || ws.featureError) return <p class="error">地図を作れませんでした: {error || ws.featureError}</p>;
    if (!inp) return <p class="sub">読み込んでいます…</p>;
    if (which === "all") return <AllMaps inp={inp} />;
    if (which === "join" || which === "join-lite") return <JoinMap inp={inp} lite={which === "join-lite"} />;
    const f = inp.features.find((x) => x.id === which);
    if (!f) return <p class="sub">機能「{which}」が見つかりません（名前が変わったか、消えた可能性があります）。</p>;
    return <OneMap f={f} inp={inp} />;
  })();
  return (
    <div class="map-view" data-pq-page="map" data-pq-ref={which}>
      {body}
    </div>
  );
}

function OneMap({ f, inp }: { f: FeatureInfo; inp: MapInput }) {
  const ws = useWorkspace();
  const m = useMemo(() => featureMapSrc(f, inp), [f, inp]);
  return (
    <>
      <div class="fmhead">
        <h2>
          <small>{f.kindLabel}</small> {f.name} の地図
        </h2>
        <button class="mini" title="ツリーをこの機能のファイルだけにする" onClick={() => ws.setFeature(f.id)}>
          ツリーをこの機能で絞る
        </button>
        <button class="mini" onClick={() => ws.openMap("all")}>
          全部の機能の地図 ▸
        </button>
      </div>
      <p class="fmnote">{f.kindDesc}。箱は読む順の区切り（置き場所）。色が置き場所の役目、線がつながりの意味。</p>
      <Legend />
      <ZoomFig src={m.src} targets={m.targets} zkey={`one:${f.id}`} files={f.files.length} />
      <MapReadOrder f={f} />
    </>
  );
}

function AllMaps({ inp }: { inp: MapInput }) {
  const ws = useWorkspace();
  const kinds = [...new Map(inp.features.map((f) => [f.kind, f.kindLabel])).entries()];
  const anchor = (f: FeatureInfo) => `fma-${inp.features.indexOf(f)}`;
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  // 目次はたためる（覚える）。スクロールに合わせて、いま見ている地図の札を光らせ、名前を出す
  const [fold, setFold] = useStored("icv.fmaFold", (raw) => raw === "1", (v) => (v ? "1" : "0"));
  const [now, setNow] = useState<string | null>(null);
  const idxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = idxRef.current;
    let box: HTMLElement | null = bar?.parentElement ?? null;
    while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    if (!bar || !box) return;
    let raf = 0;
    const mark = () => {
      raf = 0;
      const edge = bar.getBoundingClientRect().bottom + 12;
      let hit: string | null = null;
      for (const sec of box!.querySelectorAll<HTMLElement>("section.fma-one")) {
        if (sec.getBoundingClientRect().top <= edge) hit = sec.id;
        else break;
      }
      setNow(hit);
    };
    const on = () => (raf ||= requestAnimationFrame(mark));
    box.addEventListener("scroll", on, { passive: true });
    return () => (box!.removeEventListener("scroll", on), cancelAnimationFrame(raf));
  }, []);
  const nowF = inp.features.find((f) => anchor(f) === now);
  return (
    <>
      <div class="fmhead">
        <h2>
          全部の機能の地図 <small>{inp.features.length} 個</small>
        </h2>
        <button class="mini" onClick={() => ws.openMap("join")}>
          全部つないだ 1 枚の地図 ▸
        </button>
        <button class="mini" onClick={() => ws.openMap("join-lite")}>
          起動の入口の線なし ▸
        </button>
      </div>
      <p class="fmnote">機能ごとの地図を、種類ごとに並べています。図は上から順に描くので、全部そろうまで少しかかります。読む順は「この地図だけ開く ▸」から。</p>
      <Legend open={false} />
      <div class={`fma-index ${fold ? "folded" : ""}`} ref={idxRef}>
        <div class="fma-idxbar">
          <button class="link" title="目次をたたむ・開く" onClick={() => setFold(!fold)}>
            {fold ? "▸ 目次を開く" : "▾ 目次をたたむ"}
          </button>
          <span>
            いま見ている地図: <b>{nowF ? `${nowF.kindLabel} ${nowF.name}` : "—"}</b>
          </span>
          <button class="link" title="ページの先頭へ" onClick={() => idxRef.current?.closest(".map-view")?.scrollIntoView({ behavior: "smooth", block: "start" })}>
            ↑ 先頭へ
          </button>
        </div>
        {!fold && kinds.map(([kind, label]) => (
          <div key={kind}>
            <b>{label}</b>{" "}
            {inp.features
              .filter((f) => f.kind === kind)
              .map((f) => (
                <button class={`chip ${now === anchor(f) ? "on" : ""}`} onClick={() => go(anchor(f))}>
                  {f.name}
                </button>
              ))}
          </div>
        ))}
      </div>
      {kinds.map(([kind, label]) => (
        <>
          <h2 class="fma-group">
            {label} <small>{inp.features.filter((f) => f.kind === kind).length} 個</small>
          </h2>
          {inp.features
            .filter((f) => f.kind === kind)
            .map((f) => (
              <section class="fma-one" id={anchor(f)} key={f.id}>
                <div class="fmhead">
                  <h3>
                    <small>{f.kindLabel}</small> {f.name}
                  </h3>
                  <button class="mini" onClick={() => ws.openMap(f.id)}>
                    この地図だけ開く ▸
                  </button>
                  <button class="mini" onClick={() => ws.setFeature(f.id)}>
                    ツリーをこの機能で絞る
                  </button>
                </div>
                <AllOne f={f} inp={inp} />
              </section>
            ))}
        </>
      ))}
    </>
  );
}

function AllOne({ f, inp }: { f: FeatureInfo; inp: MapInput }) {
  const m = useMemo(() => featureMapSrc(f, inp), [f, inp]);
  return <ZoomFig src={m.src} targets={m.targets} zkey={`all:${f.id}`} files={f.files.length} />;
}

function JoinMap({ inp, lite }: { inp: MapInput; lite: boolean }) {
  const ws = useWorkspace();
  const m = useMemo(() => joinMapSrc(inp, lite), [inp, lite]);
  return (
    <>
      <div class="fmhead">
        <h2>
          {lite ? "つないだ地図（起動の入口の線なし）" : "全部つないだ地図"}{" "}
          <small>
            {inp.features.length} 個の機能・箱 {m.boxes} 個・線 {m.edges} 本
          </small>
        </h2>
        <button class="mini" onClick={() => ws.openMap("all")}>
          機能ごとに並べて見る ▸
        </button>
        <button class="mini" onClick={() => ws.openMap(lite ? "join" : "join-lite")}>
          {lite ? "全部の線の地図 ▸" : "起動の入口の線なしの地図 ▸"}
        </button>
      </div>
      {lite && <p class="fmnote">全部つないだ地図から、起動の入口（と組み立て役）が機能の箱を import している線を省いた版です。そのほかの線は同じです。</p>}
      <p class="fmnote">
        全部の機能を 1 枚につないだ図です。枠が 1 つの機能で、中の箱は読む順の区切り（色が置き場所の役目）。いくつもの機能に入っているファイルは、先に描いた機能の箱にだけ入れます。機能をまたぐ線は「HTTP
        で呼ぶ」（画面 → URL を受けるファイル）、「テーブルを使う」、「送る」「受け取る」（データの流れ）、「import して使う」。
      </p>
      <Legend open={false} />
      <ZoomFig src={m.src} targets={m.targets} zkey={lite ? "join-lite" : "join"} />
    </>
  );
}

/** 地図の下の読む順（ツリーの上のものと同じ並び。こちらは開いたまま） */
function MapReadOrder({ f }: { f: FeatureInfo }) {
  const ws = useWorkspace();
  const order = f.order.filter((o) => ws.fileSet.has(o.path));
  let sec = "";
  return (
    <div class="map-order">
      <b>読む順</b>{" "}
      <small class="sub">
        {order.length} 個中 {order.filter((o) => ws.reads[o.path]).length} 個読んだ
      </small>
      <ol>
        {order.map((o, i) => {
          const head = o.sec !== sec ? <li class="ro-sec">{(sec = o.sec)}</li> : null;
          return (
            <>
              {head}
              <li class={`ro-item ${ws.reads[o.path] ? "read" : ""} ${ws.changedFiles.has(o.path) ? "chg" : ""}`}>
                <span class="ro-n">{i + 1}</span>
                <button class="link" title={o.path} onClick={() => ws.openFile(o.path)}>
                  {ws.layout.shortPath(o.path)}
                </button>
                {ws.reads[o.path] && <span class="read-mark">✓</span>}
              </li>
            </>
          );
        })}
      </ol>
    </div>
  );
}

const COLORS: [cls: string, name: string, desc: string][] = [
  ["entry", "入口", "URL・画面・コマンドを受ける所（profile の layers の color: entry）"],
  ["work", "仕事の手順", "処理の本体（service・フック など。work）"],
  ["rule", "決まり・型", "業務の決まり・型・interface（rule）"],
  ["data", "DB・外とのやり取り", "DB・外部サービスと実際にやり取りする所（data）"],
  ["view", "画面の部品", "画面の一部を描く所（view）"],
  ["other", "そのほか", "置き場所が決まっていないもの・道具（other）"],
  ["start", "起動が使うもの", "起動の入口から使う組み立て役など"],
];

/** 地図の見方（箱の色 = 置き場所の役目、線 = つながりの意味）。1 つの機能の地図・全部の地図・つないだ地図で共通 */
function Legend({ open: initial = true }: { open?: boolean }) {
  // 開け閉めは、ページの種類ごとに覚える（1 つの地図は開いて、全部の地図は閉じて始める）
  const [open, setOpen] = useStored(`icv.mapLegend.${initial ? "one" : "all"}`, (raw) => (raw === null ? initial : raw === "1"), (v) => (v ? "1" : "0"));
  return (
    <details class="fmlegend" open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>地図の見方（箱の色 = 置き場所の役目、線 = つながりの意味）</summary>
      <div class="lgcols">
        <div>
          <b>箱</b>
          <table class="lgtable">
            <tbody>
              {COLORS.map(([cls, name, desc]) => (
                <tr key={cls}>
                  <td>
                    <span class={`lgchip ${cls}`} />
                  </td>
                  <td>
                    <b>{name}</b>
                  </td>
                  <td>
                    <small>{desc}</small>
                  </td>
                </tr>
              ))}
              <tr>
                <td>
                  <span class="lgchip chg" />
                </td>
                <td>
                  <b>太い橙の枠</b>
                </td>
                <td>
                  <small>ブランチ・PR で変わったファイルがある区切り</small>
                </td>
              </tr>
              <tr>
                <td>
                  <span class="lgchip table" />
                </td>
                <td>
                  <b>ピンクの円柱</b>
                </td>
                <td>
                  <small>DB のテーブル（押すと、ツリーをそのテーブルで絞る・その地図を開く）</small>
                </td>
              </tr>
              <tr>
                <td>
                  <span class="lgchip flow" />
                </td>
                <td>
                  <b>水色の丸い箱</b>
                </td>
                <td>
                  <small>データの流れ（import ではなく、同じ名前でつながる）</small>
                </td>
              </tr>
              <tr>
                <td>
                  <span class="lgchip peer" />
                </td>
                <td>
                  <b>橙の六角形</b>
                </td>
                <td>
                  <small>ほかの機能（押すと、ツリーをその機能で絞る・その地図を開く）</small>
                </td>
              </tr>
              <tr>
                <td>
                  <span class="lgchip how" />
                </td>
                <td>
                  <b>緑の丸い箱</b>
                </td>
                <td>
                  <small>入口を動かすコマンド（package.json の scripts など）</small>
                </td>
              </tr>
              <tr>
                <td>
                  <span class="lgchip other" />
                </td>
                <td>
                  <b>灰の六角形</b>
                </td>
                <td>
                  <small>組み立て役（container.ts など）が、import ではつながらない 2 つをつなぐ所（押すとその行へ）</small>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div>
          <b>線</b> <small class="sub">（矢印の根元が使う側、先が使われる側。線の上の文字が何をしているか、その下の小さい字がコードでの書き方）</small>
          <table class="lgtable">
            <tbody>
              <tr>
                <td>
                  <span class="lgline solid" />
                </td>
                <td>
                  <b>実線「import して使う」</b>
                </td>
                <td>
                  <small>根元のファイルが先のファイルを import して、中の関数・クラスを呼んでいる</small>
                </td>
              </tr>
              <tr>
                <td>
                  <span class="lgline dotted" />
                </td>
                <td>
                  <b>点線「型を使う」</b>
                </td>
                <td>
                  <small>import しているが、呼ぶのではなく、型（データの形）だけを使う。中身を追わなくても、だいたい読める</small>
                </td>
              </tr>
              <tr>
                <td>
                  <span class="lgline dotted purple" />
                </td>
                <td>
                  <b>紫の点線「中身（実装）はこちら」</b>
                </td>
                <td>
                  <small>根元が interface（形だけの約束）、先がその中身を書いたクラス（implements）</small>
                </td>
              </tr>
              <tr>
                <td>
                  <span class="lgline thick" />
                </td>
                <td>
                  <b>太線「HTTP で呼ぶ」「SSE でつなぐ」</b>
                </td>
                <td>
                  <small>import ではなく、URL を呼んでつながる（画面 → URL を受けるファイル）</small>
                </td>
              </tr>
              <tr>
                <td>
                  <span class="lgline solid" />
                </td>
                <td>
                  <b>「テーブルを使う」</b>
                </td>
                <td>
                  <small>テーブルの定義を import して、そのテーブルを使っている</small>
                </td>
              </tr>
              <tr>
                <td>
                  <span class="lgline dotted cyan" />
                </td>
                <td>
                  <b>水色の点線「送る」「受け取る」</b>
                </td>
                <td>
                  <small>データの流れ（矢印はデータの向き）</small>
                </td>
              </tr>
              <tr>
                <td>
                  <span class="lgline solid" />
                </td>
                <td>
                  <b>「このコマンドで動かす」</b>
                </td>
                <td>
                  <small>緑の箱のコマンドが、そのファイルを動かす</small>
                </td>
              </tr>
              <tr>
                <td>
                  <span class="lgline dotted orange" />
                </td>
                <td>
                  <b>橙の点線「組み立て役が使う」「受け取ったものを渡す」</b>
                </td>
                <td>
                  <small>組み立て役の 1 つの文で、左のファイルのものを使い、受け取ったものを右の入口に渡している</small>
                </td>
              </tr>
            </tbody>
          </table>
          <p class="lgnote">
            <b>矢印は「誰が誰を知っているか（依存の向き）」</b>で、データの向きではありません。先のファイルが export したものを、根元のファイルが import しています。データの向きを表すのは、水色の点線だけです。
          </p>
        </div>
      </div>
    </details>
  );
}
