// サイドバーの「検索」タブ。フォルダ全体から文字を探す。
// - 打つたびに探す（300 ミリ秒待ってから。Enter ですぐ）。⇧⌘F（Ctrl+Shift+F）で、選んだ文字か最後に押した名前を入れて開く
// - 「対象のパスを指定」で、探すパス・除くパスを書ける（例: src/**, *.ts）。オプションとパスは覚える
// - 上に「ファイル名」（名前に当たるファイル。6 個まで）と「名前の定義」（関数・型など。8 個まで）
// - 文字が当たった所は、種類（コード・テスト・文書・設定・自動で作られるもの）ごとに分ける。コード以外ははじめ閉じる
// - ファイルは、名前に検索語が入っているものを先に、あとは当たった行が多い順。ファイルごとに 5 行まで出し、「あと N 行」で残り
// - 当たった所に印を付ける。押すとその行を開き、ファイル内検索にも同じ言葉を入れる
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { fileKind, KIND_ORDER, type FileKind } from "../../../shared/file-kind.ts";
import { buildMatcher } from "../../../shared/search-matcher.ts";
import type { SearchHit, SearchQuery, SearchResult, SymbolHit } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { esc as escapeHtml } from "../../lib/html.ts";
import { handOffFind, OPEN_SEARCH_EVENT } from "../../lib/handoff.ts";
import { MOD } from "../../lib/platform.ts";
import { useStored } from "../../lib/stored.ts";
import { FileIcon } from "../files/FileIcon.tsx";
import { useWorkspace } from "../workspace/context.ts";

type Opts = { caseSensitive: boolean; wholeWord: boolean; regex: boolean; include: string; exclude: string; adv: boolean };
const DEFAULT: Opts = { caseSensitive: false, wholeWord: false, regex: false, include: "", exclude: "", adv: false };
const LINES = 5;
const FILE_OPEN = 12;

const isTest = (p: string) => /(\.test\.|\.spec\.|(^|\/)(tests?|__tests__)\/)/.test(p);

/** 当たった所を <mark> で囲んだ HTML。長い行は、最初の当たりの少し前から出す */
function markHtml(text: string, re: RegExp | null): string {
  let t = text.replace(/^\s+/, "");
  if (!re) return escapeHtml(t);
  re.lastIndex = 0;
  const first = re.exec(t);
  if (first && first.index > 50) t = `…${t.slice(first.index - 30)}`;
  let out = "";
  let last = 0;
  re.lastIndex = 0;
  for (const m of t.matchAll(re)) {
    if (!m[0]) continue;
    out += `${escapeHtml(t.slice(last, m.index))}<mark>${escapeHtml(m[0])}</mark>`;
    last = m.index! + m[0].length;
  }
  return out + escapeHtml(t.slice(last));
}

export function SearchPanel() {
  const ws = useWorkspace();
  const [q, setQ] = useState("");
  const qRef = useRef(q);
  qRef.current = q;
  const [opts, setOpts] = useStored<Opts>(
    "icv.search",
    (raw) => {
      try {
        return { ...DEFAULT, ...JSON.parse(raw ?? "{}") };
      } catch {
        return DEFAULT;
      }
    },
    (v) => JSON.stringify(v),
  );
  const [result, setResult] = useState<{ query: SearchQuery; r: SearchResult } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [defs, setDefs] = useState<SymbolHit[]>([]);
  /** 押した結果（光ったまま残す） */
  const [picked, setPicked] = useState("");
  /** 種類ごとの開け閉め・ファイルの開け閉め・「あと N 行」を開いたファイル */
  const [kindOpen, setKindOpen] = useState<Partial<Record<FileKind, boolean>>>({});
  const [fileOpen, setFileOpen] = useState<Record<string, boolean>>({});
  const [more, setMore] = useState<Set<string>>(new Set());
  const inputRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const run = async (text: string, o: Opts) => {
    const n = ++seq.current;
    clearTimeout(timer.current);
    setError("");
    if (!text) {
      setResult(null);
      setDefs([]);
      return;
    }
    const query: SearchQuery = { q: text, caseSensitive: o.caseSensitive, wholeWord: o.wholeWord, regex: o.regex, include: o.include, exclude: o.exclude };
    setBusy(true);
    const symQ = !o.regex && /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(text.trim()) && text.trim().length >= 2 ? text.trim() : "";
    const [r, syms] = await Promise.all([
      api.search(ws.id, query).catch((e: Error) => e),
      symQ ? api.symbols(ws.id, symQ).then((x) => x.symbols).catch(() => [] as SymbolHit[]) : Promise.resolve([] as SymbolHit[]),
    ]);
    if (n !== seq.current) return; // もっと新しい検索が走っている
    setBusy(false);
    const want = symQ.toLowerCase();
    setDefs(
      syms
        .filter((h) => h.name.toLowerCase().includes(want) && ws.fileSet.has(h.path))
        // 名前がぴったりのもの → 前から合うもの → そのほか。テストのファイルは後ろ
        .map((h) => ({ h, score: (h.name.toLowerCase() === want ? 0 : h.name.toLowerCase().startsWith(want) ? 1 : 2) + (isTest(h.path) ? 3 : 0) }))
        .sort((a, b) => a.score - b.score)
        .map((x) => x.h),
    );
    if (r instanceof Error) {
      setError(r.message);
      setResult(null);
    } else {
      setResult({ query, r });
      setKindOpen({});
      setFileOpen({});
      setMore(new Set());
    }
  };
  const runSoon = (text: string, o: Opts) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => run(text, o), 300);
  };

  // ⇧⌘F で開かれたら、言葉を入れて探す
  useEffect(() => {
    const on = (e: Event) => {
      const { q: text, weak } = (e as CustomEvent<{ q: string; weak: boolean }>).detail;
      if (text && !(weak && qRef.current)) {
        setQ(text);
        run(text, opts);
      }
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    };
    window.addEventListener(OPEN_SEARCH_EVENT, on);
    return () => window.removeEventListener(OPEN_SEARCH_EVENT, on);
  }, [opts]);

  const setOpt = (o: Partial<Opts>, now = true) => {
    const next = { ...opts, ...o };
    setOpts(next);
    if (now) run(q, next);
    else runSoon(q, next);
  };

  const re = useMemo(() => {
    if (!result) return null;
    try {
      return buildMatcher(result.query, "g");
    } catch {
      return null;
    }
  }, [result]);

  const view = useMemo(() => {
    if (!result) return null;
    const ql = result.query.q.trim().toLowerCase();
    const groups = new Map<string, SearchHit[]>();
    for (const h of result.r.hits) groups.set(h.path, [...(groups.get(h.path) ?? []), h]);
    const byKind = new Map<FileKind, string[]>();
    for (const p of groups.keys()) {
      const k = fileKind(p);
      byKind.set(k, [...(byKind.get(k) ?? []), p]);
    }
    const base = (p: string) => p.slice(p.lastIndexOf("/") + 1).toLowerCase();
    const score = (p: string) => (base(p).includes(ql) ? 100_000 : 0) + groups.get(p)!.length;
    for (const list of byKind.values()) list.sort((a, b) => score(b) - score(a) || a.localeCompare(b));
    // ファイル名（正規表現のときは出さない）。空白で区切った言葉が全部入っていれば当たり。
    // ファイル名の頭で当たれば 30 点、ファイル名の中なら 20 点
    const terms = ql.split(/\s+/).filter(Boolean);
    const nameScore = (p: string) => terms.reduce((s, t) => s + (base(p).startsWith(t) ? 30 : base(p).includes(t) ? 20 : 0), 0);
    const names = result.query.regex || !terms.length
      ? []
      : ws.files
          .filter((p) => terms.every((t) => p.toLowerCase().includes(t)))
          .map((p) => ({ p, s: nameScore(p) }))
          .sort((a, b) => b.s - a.s || a.p.length - b.p.length)
          .map((x) => x.p);
    return { groups, byKind, names, lines: result.r.hits.length };
  }, [result, ws.files]);

  const openHit = (path: string, line: number) => {
    ws.openFile(path, { start: line, end: line });
    if (result) handOffFind(path, { q: result.query.q, caseSensitive: result.query.caseSensitive, wholeWord: result.query.wholeWord, regex: result.query.regex });
  };

  const toggle = (k: "caseSensitive" | "wholeWord" | "regex", label: string, title: string) => (
    <button type="button" class="toggle" aria-pressed={opts[k]} title={title} onClick={() => setOpt({ [k]: !opts[k] })}>
      {label}
    </button>
  );
  const firstKind = view && KIND_ORDER.find((k) => view.byKind.has(k.kind))?.kind;

  return (
    <div class="search">
      <form
        class="search-bar"
        onSubmit={(e) => {
          e.preventDefault();
          run(q, opts);
        }}
      >
        <input
          ref={inputRef}
          value={q}
          placeholder="リポジトリ全体を検索"
          onInput={(e) => {
            setQ(e.currentTarget.value);
            runSoon(e.currentTarget.value, opts);
          }}
        />
        {toggle("caseSensitive", "Aa", "大文字と小文字を区別する")}
        {toggle("wholeWord", "ab", "単語全体で探す")}
        {toggle("regex", ".*", "正規表現")}
      </form>
      <button
        class="link search-adv-toggle"
        onClick={() => (opts.adv && (opts.include || opts.exclude) ? setOpt({ adv: false, include: "", exclude: "" }) : setOpt({ adv: !opts.adv }, false))}
      >
        対象のパスを指定 {opts.adv || opts.include || opts.exclude ? "▾" : "▸"}
      </button>
      {(opts.adv || opts.include || opts.exclude) && (
        <div class="search-adv">
          <input value={opts.include} spellcheck={false} placeholder="対象（例: src/web/**, *.ts）" onInput={(e) => setOpt({ include: e.currentTarget.value }, false)} />
          <input value={opts.exclude} spellcheck={false} placeholder="除外（例: *.test.ts, docs/**）" onInput={(e) => setOpt({ exclude: e.currentTarget.value }, false)} />
        </div>
      )}
      {error && <p class="error">{error}</p>}
      {busy && <p class="sub">検索しています…</p>}
      {!busy && view && result && (
        <p class="sub">
          {view.lines} 行（{view.groups.size} ファイル）{result.r.truncated ? `・最初の ${view.lines} 行だけ表示` : ""}
        </p>
      )}
      <div class="search-results">
        {!result && !error && (
          <p class="sub search-hint">
            フォルダのすべてのファイルから探します。名前（関数・クラス・型など）を入れると、それが定義されている所も上に出ます。
            <br />
            {MOD === "⌘" ? "⇧⌘F" : "Ctrl+Shift+F"} でいつでもここを開けます（選んだ文字・最後に押した名前が入ります）。結果を押すと、その行へ移ります。
            <br />
            ファイル名と名前だけを探すなら、「ファイル」タブのツリーの検索欄（{MOD}P・{MOD}K）が速く探せます。
          </p>
        )}
        {view && view.names.length > 0 && (
          <div class="search-group">
            <div class="search-sec">
              ファイル名{view.names.length > 6 && <small class="sub"> 上位 6 個 / {view.names.length} 個（ツリーの検索欄 {MOD}P でもっと探せます）</small>}
            </div>
            {view.names.slice(0, 6).map((p) => {
              const i = p.lastIndexOf("/");
              return (
                <button key={p} class="search-hit fname" onClick={() => ws.openFile(p)} title={p}>
                  <FileIcon path={p} />
                  <span class="tx">
                    <b>{p.slice(i + 1)}</b> <small class="sub">{p.slice(0, i)}</small>
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {defs.length > 0 && (
          <div class="search-group">
            <div class="search-sec">
              名前の定義（関数・クラス・型など）{defs.length > 8 && <small class="sub"> 最初の 8 個 / {defs.length} 個</small>}
            </div>
            {defs.slice(0, 8).map((h) => (
              <button key={`${h.path}:${h.line}:${h.name}`} class="search-hit" onClick={() => ws.openFile(h.path, { start: h.line, end: h.line })} title={`${h.path}:${h.line}`}>
                <span class="badge">{h.kind}</span>
                <span class="tx">
                  {h.container ? `${h.container}.` : ""}
                  {h.name} <small class="sub">{h.path}</small>
                </span>
              </button>
            ))}
          </div>
        )}
        {view && (view.names.length > 0 || defs.length > 0) && <div class="search-sec">文字が一致した所</div>}
        {view && view.groups.size === 0 && <p class="sub search-hint">見つかりませんでした</p>}
        {view &&
          KIND_ORDER.filter((k) => view.byKind.has(k.kind)).map(({ kind, label }) => {
            const list = view.byKind.get(kind)!;
            const open = kindOpen[kind] ?? (kind === "code" || kind === firstKind);
            const lines = list.reduce((a, p) => a + view.groups.get(p)!.length, 0);
            return (
              <div key={kind} class="search-kind">
                <button class="search-kind-head" aria-expanded={open} onClick={() => setKindOpen({ ...kindOpen, [kind]: !open })}>
                  <span class="chev">›</span>
                  {label}
                  <small class="sub">
                    {list.length} ファイル・{lines} 行
                  </small>
                </button>
                {open &&
                  list.map((path, idx) => {
                    const hits = view.groups.get(path)!;
                    const fOpen = fileOpen[path] ?? idx < FILE_OPEN;
                    const shown = more.has(path) ? hits : hits.slice(0, LINES);
                    const i = path.lastIndexOf("/");
                    return (
                      <div key={path} class="search-group">
                        <button class="search-file" aria-expanded={fOpen} onClick={() => setFileOpen({ ...fileOpen, [path]: !fOpen })} title={path}>
                          <span class="chev">›</span>
                          <FileIcon path={path} />
                          <b>{path.slice(i + 1)}</b>
                          <small class="sub dir">{path.slice(0, i)}</small>
                          <small class="n">{hits.length}</small>
                        </button>
                        {fOpen &&
                          shown.map((h) => (
                            <button key={h.line} class={`search-hit ${picked === `${path}:${h.line}` ? "on" : ""}`} onClick={() => (setPicked(`${path}:${h.line}`), openHit(path, h.line))} title={`${path}:${h.line}`}>
                              <span class="ln">{h.line}</span>
                              <span class="tx" dangerouslySetInnerHTML={{ __html: markHtml(h.text, re) }} />
                            </button>
                          ))}
                        {fOpen && hits.length > shown.length && (
                          <button class="link search-more" onClick={() => setMore(new Set(more).add(path))}>
                            あと {hits.length - shown.length} 行を見る
                          </button>
                        )}
                      </div>
                    );
                  })}
              </div>
            );
          })}
      </div>
    </div>
  );
}
