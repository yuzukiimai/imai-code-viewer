// 拡大・縮小と移動ができる mermaid の図。地図で使う。
// - ボタン（－・＋・全体を入れる・元の大きさ）、⌘（Ctrl）+ ホイール・ピンチで拡大縮小、ドラッグで移動
// - 倍率は図ごと（zkey）に覚える（ページを開き直すまで）
// - 箱を押すと、行き先（ファイル・機能・行）を選ぶメニューを出す。ファイルが 1 つだけの箱は、そのまま開く
// - 箱にマウスを置くと、その箱とつながる線・相手の箱を光らせ、ほかを薄くする。線や線の文字に置くと、その線と両端の箱。
//   押すと光らせたままにする（図の何も無い所を押すと戻る）
import { useEffect, useRef, useState } from "preact/hooks";
import type { MapTarget } from "../../../shared/feature-map.ts";
import { renderMermaidIn } from "../markdown/mermaid.ts";
import { useWorkspace } from "../workspace/context.ts";

type Zoom = number | "fit";
const zooms = new Map<string, Zoom>();

export function ZoomFig({ src, targets, zkey, initial = "fit", files }: { src: string; targets: Record<string, MapTarget>; zkey: string; initial?: Zoom; /** 図に入っているファイルの数（上に出す） */ files?: number }) {
  const ws = useWorkspace();
  const [showSrc, setShowSrc] = useState(false);
  const fig = useRef<HTMLDivElement>(null);
  const [pct, setPct] = useState("");
  const [menu, setMenu] = useState<{ x: number; y: number; t: MapTarget } | null>(null);
  const zoomOf = () => zooms.get(zkey) ?? initial;
  const svgOf = () => fig.current?.querySelector<SVGSVGElement>(".mermaid-block > svg") ?? null;
  const widthOf = (svg: SVGSVGElement) => {
    const vb = (svg.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
    return vb.length === 4 && vb[2]! > 0 ? vb[2]! : 0;
  };
  const scale = () => {
    const svg = svgOf();
    const w = svg && widthOf(svg);
    if (!w || !fig.current) return 1;
    const z = zoomOf();
    return z === "fit" ? Math.min(1, Math.max(0.05, (fig.current.clientWidth - 24) / w)) : z;
  };
  const apply = () => {
    const svg = svgOf();
    const w = svg && widthOf(svg);
    if (!svg || !w) return;
    const z = scale();
    svg.style.maxWidth = "none";
    svg.style.width = `${Math.round(w * z)}px`;
    svg.style.height = "auto";
    setPct(`${Math.round(z * 100)}%`);
  };
  /** 拡大・縮小。at: 動かさずにおく点（ホイールはマウスの下、ボタンは図の真ん中） */
  const zoom = (how: "in" | "out" | "fit" | "1" | number, at?: { x: number; y: number }) => {
    const el = fig.current;
    if (!el || !svgOf()) return;
    const before = scale();
    const next: Zoom = how === "fit" ? "fit" : how === "1" ? 1 : Math.min(3, Math.max(0.05, before * (how === "in" ? 1.25 : how === "out" ? 0.8 : how)));
    zooms.set(zkey, next);
    const px = at?.x ?? el.clientWidth / 2;
    const py = at?.y ?? el.clientHeight / 2;
    const cx = el.scrollLeft + px;
    const cy = el.scrollTop + py;
    apply();
    const r = scale() / before;
    el.scrollLeft = cx * r - px;
    el.scrollTop = cy * r - py;
  };

  useEffect(() => {
    const el = fig.current;
    if (!el) return;
    // 描けたら、押せる箱にマウスを置いたとき中のファイルを出す
    const onDone = () => {
      apply();
      for (const g of el.querySelectorAll<SVGGElement>("g.node")) {
        const id = g.id.match(/flowchart-(\w+)-\d+$/)?.[1];
        const t = id ? targets[id] : undefined;
        if (!t || g.querySelector(":scope > title")) continue;
        const tip =
          t.kind === "feature"
            ? "押すと、ツリーで絞る・地図を開くを選べる"
            : t.kind === "files"
              ? t.files.length === 1
                ? `押すと開く\n${t.files[0]}`
                : `押すと、開くファイルを選べる（${t.files.length} 個）\n${t.files.join("\n")}`
              : `押すと開く\n${t.file}:${t.line}`;
        const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
        title.textContent = tip;
        g.prepend(title);
      }
    };
    el.addEventListener("icv-mermaid-done", onDone);
    renderMermaidIn(el);
    // ⌘（Ctrl）+ ホイール（トラックパッドのピンチも、ブラウザには Ctrl + ホイールで届く）
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const b = el.getBoundingClientRect();
      zoom(Math.exp(-e.deltaY / 300), { x: e.clientX - b.left, y: e.clientY - b.top });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    // ドラッグで移動。少しでも動かしたら、離したときのクリック（箱を押す）はしない
    let drag: { x: number; y: number; left: number; top: number; moved: boolean } | null = null;
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || !svgOf()) return;
      drag = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, moved: false };
    };
    const onMove = (e: PointerEvent) => {
      const d = drag;
      if (!d) return;
      if (e.buttons === 0) {
        drag = null;
        el.classList.remove("dragging");
        document.body.classList.remove("grabbing");
        return;
      }
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
      d.moved = true;
      el.classList.add("dragging");
      document.body.classList.add("grabbing");
      el.scrollLeft = d.left - (e.clientX - d.x);
      el.scrollTop = d.top - (e.clientY - d.y);
      e.preventDefault();
    };
    const onUp = () => {
      const d = drag;
      drag = null;
      if (!d?.moved) return;
      el.classList.remove("dragging");
      document.body.classList.remove("grabbing");
      const swallow = (e: Event) => (e.stopPropagation(), e.preventDefault());
      el.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => el.removeEventListener("click", swallow, { capture: true }), 0);
    };
    const onResize = () => zoomOf() === "fit" && apply();
    el.addEventListener("pointerdown", onDown);
    addEventListener("pointermove", onMove);
    addEventListener("pointerup", onUp);
    addEventListener("resize", onResize);
    return () => {
      if (drag) document.body.classList.remove("grabbing");
      el.removeEventListener("icv-mermaid-done", onDone);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", onDown);
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerup", onUp);
      removeEventListener("resize", onResize);
    };
  }, [src]);

  // メニューは、外を押すか Esc で閉じる
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    const onDown = (e: MouseEvent) => !(e.target as HTMLElement).closest(".map-menu") && setMenu(null);
    addEventListener("keydown", onKey);
    addEventListener("mousedown", onDown);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("mousedown", onDown);
    };
  }, [menu]);

  // 光らせる。mermaid の箱の id は「…-flowchart-n3-0」、線は data-id が「L_根元_先_番号」の形（箱の id に _ は使っていない）
  const pinned = useRef(false);
  const nodeId = (el: Element | null) => el?.closest("g.node")?.id.match(/flowchart-(\w+)-\d+$/)?.[1];
  const edgeEnds = (el: Element | null): [string, string] | null => {
    const d = el?.closest("[data-id^='L_']")?.getAttribute("data-id")?.split("_");
    return d && d.length >= 4 ? [d[1]!, d[2]!] : null;
  };
  const highlight = (target: Element | null, pin = false) => {
    const svg = svgOf();
    if (!svg || (pinned.current && !pin)) return;
    for (const x of svg.querySelectorAll(".hl")) x.classList.remove("hl");
    const node = nodeId(target);
    const ends = node ? null : edgeEnds(target);
    pinned.current = pin && !!(node || ends);
    if (!node && !ends) return svg.classList.remove("hl-on");
    const on = new Set<string>(node ? [node] : ends!);
    for (const p of svg.querySelectorAll("[data-id^='L_']")) {
      const [, a, b] = p.getAttribute("data-id")!.split("_");
      const hit = node ? a === node || b === node : a === ends![0] && b === ends![1];
      if (!hit) continue;
      (p.closest(".edgeLabel") ?? p).classList.add("hl");
      if (node) on.add(a!).add(b!);
    }
    for (const g of svg.querySelectorAll("g.node")) if (on.has(nodeId(g) ?? "")) g.classList.add("hl");
    svg.classList.add("hl-on");
  };

  const onClick = (e: MouseEvent) => {
    highlight(e.target as Element, true);
    const g = (e.target as Element).closest("g.node");
    const id = nodeId(g);
    const t = id ? targets[id] : undefined;
    if (!t) return;
    if (t.kind === "files" && t.files.length === 1) return ws.openFile(t.files[0]!);
    if (t.kind === "line") return ws.openFile(t.file, { start: t.line, end: t.line });
    const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setMenu({ x: e.clientX - b.left, y: e.clientY - b.top, t });
  };
  const feat = menu?.t.kind === "feature" ? ws.featureList?.find((f) => f.id === (menu.t as { id: string }).id) : null;

  return (
    <div class="zroot">
      <div class="jzbar">
        <button class="mini" title="縮小" onClick={() => zoom("out")}>
          －
        </button>
        <span class="jzval">{pct}</span>
        <button class="mini" title="拡大" onClick={() => zoom("in")}>
          ＋
        </button>
        <button class="mini" title="図の横幅を画面に合わせる" onClick={() => zoom("fit")}>
          全体を入れる
        </button>
        <button class="mini" title="文字が読める元の大きさ" onClick={() => zoom("1")}>
          元の大きさ
        </button>
        <small class="sub">⌘（Ctrl）+ ホイール・ピンチで拡大縮小、ドラッグで移動。箱を押すと開く</small>
        <span class="spacer" />
        {files != null && <small class="sub">{files} ファイル（テストを含む）</small>}
        <button class="link" onClick={() => setShowSrc(!showSrc)} title="図のもとの mermaid の文字">
          {showSrc ? "元の文字を隠す" : "元の文字を見る"}
        </button>
      </div>
      {showSrc && <pre class="code mm-src">{src}</pre>}
      <div class="mmfig-wrap">
        <div class="mmfig" ref={fig} onClick={onClick} onMouseOver={(e) => highlight(e.target as Element)} onMouseLeave={() => highlight(null)}>
          <div key={src} class="mermaid-block" data-src={src} />
        </div>
        {menu && (
          <div class="map-menu" style={{ left: `${menu.x}px`, top: `${menu.y}px` }}>
            {menu.t.kind === "files" &&
              menu.t.files.map((f) => (
                <button key={f} class="link" title={f} onClick={() => (setMenu(null), ws.openFile(f))}>
                  {ws.reads[f] ? "✓ " : ""}
                  {f.split("/").at(-1)} <small class="sub">{ws.layout.shortPath(f).split("/").slice(0, -1).join("/")}</small>
                </button>
              ))}
            {menu.t.kind === "feature" &&
              (feat ? (
                <>
                  <b>
                    {feat.kindLabel} {feat.name}
                  </b>
                  <button class="link" onClick={() => (setMenu(null), ws.setFeature(feat.id))}>
                    ツリーをこの機能で絞る
                  </button>
                  <button class="link" onClick={() => (setMenu(null), ws.openMap(feat.id))}>
                    この機能の地図を開く ▸
                  </button>
                </>
              ) : (
                <small class="sub">この機能は一覧にありません</small>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}
