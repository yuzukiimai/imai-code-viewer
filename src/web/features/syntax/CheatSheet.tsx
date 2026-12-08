// 文法の早見表。辞書（lib/syntax/dictionary.ts）の項目を、言語で絞ったり言葉で探したりして並べる。
// コードのホバーの「早見表で見る」から開くと、その項目を開いてそこへ移る。
// このリポジトリで使っている数と、使っている所の例（server/code/usage.ts）も出す。
// TS 以外の言語・設定ファイル（lib/syntax/dictionary-other.ts）は、言語ごとに選べる。大きいので、早見表を開いたときに読み込む。
import { AskAbout } from "../threads/AskAbout.tsx";
import { useEffect, useMemo, useState } from "preact/hooks";
import { SYNTAX, type SyntaxEntry } from "../../lib/syntax/dictionary.ts";
import type { OtherGroup } from "../../lib/syntax/dictionary-other.ts";
import { Examples } from "../learn/ApiSection.tsx";
import { useUsage } from "../learn/useUsage.ts";
import { LangBadge, SyntaxEntryBody } from "./SyntaxEntryView.tsx";

type Filter = "all" | "JS" | "TS" | "React" | "basic";
const FILTERS: Record<Filter, string> = { all: "JS・TS のすべて", JS: "JavaScript", TS: "TypeScript", React: "React（JSX）", basic: "基本の記号とキーワード" };
/** ほかの言語・設定ファイルを選んだときの値（o: の後ろに、その組の名前） */
const OTHER_PREFIX = "o:";

const match = (e: SyntaxEntry, f: string) =>
  f === "all" ? true : f === "basic" ? e.group === "basic" : e.group === "main" && (e.lang === f || (f === "JS" && e.lang === "JS・TS"));

/** 例を色付けするときのファイル名（拡張子で言語が決まる） */
const FILE_OF: Record<string, string> = {
  sh: "x.sh",
  py: "x.py",
  docker: "Dockerfile",
  sql: "x.sql",
  yaml: "x.yaml",
  compose: "x.yaml",
  gitlab: "x.yaml",
  pkg: "x.jsonc",
  tsconfig: "x.jsonc",
  md: "x.md",
  html: "x.html",
};

type Row = { key: string; title: string; desc: string; e: SyntaxEntry | null; body: Omit<SyntaxEntry, "lang" | "group" | "title" | "desc">; group?: string; file: string };

export function CheatSheet({ focus }: { focus?: string | null }) {
  // 選んだ言語はブラウザが覚える
  const [filter, setFilterState] = useState<string>(() => {
    const f = localStorage.getItem("icv.cheatFilter");
    return f && (f in FILTERS || f.startsWith(OTHER_PREFIX)) ? f : "all";
  });
  const setFilter = (f: string) => {
    localStorage.setItem("icv.cheatFilter", f);
    setFilterState(f);
  };
  const [q, setQ] = useState("");
  const [openKeys, setOpenKeys] = useState<Set<string>>(new Set());
  const usage = useUsage();
  const [others, setOthers] = useState<OtherGroup[]>([]);
  useEffect(() => {
    import("../../lib/syntax/dictionary-other.ts").then((m) => setOthers(m.OTHER_GROUPS));
  }, []);

  // ホバーから来たら、その項目を開いてそこへ移る
  useEffect(() => {
    if (!focus) return;
    // ほかの言語の項目なら、その組を選ぶ（辞書を読み込むまで待つ）
    const g = SYNTAX[focus] ? null : others.find((x) => x.entries[focus]);
    if (!SYNTAX[focus] && !g) return;
    setFilterState(g ? OTHER_PREFIX + g.label : "all");
    setQ("");
    setOpenKeys(new Set([focus]));
    requestAnimationFrame(() => document.getElementById(`syn-${focus}`)?.scrollIntoView({ block: "start" }));
  }, [focus, others]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const rows: Row[] = [
      ...Object.entries(SYNTAX)
        .filter(([, e]) => s || match(e, filter))
        .map(([key, e]) => ({ key, title: e.title, desc: e.desc, e, body: e, file: "x.tsx" })),
      ...others
        .filter((g) => s || filter === OTHER_PREFIX + g.label)
        .flatMap((g) =>
          Object.entries(g.entries).map(([key, e]) => ({
            key,
            title: e.title,
            desc: e.desc,
            e: null,
            body: e,
            group: g.label,
            file: g.label === "mise.toml" ? "x.toml" : (FILE_OF[g.lang] ?? "x.txt"),
          })),
        ),
    ];
    // 探しているときは、すべての言語・設定から探す（見出し・説明・いつ使う・使わずに書くと・例・注意）
    return s ? rows.filter((r) => [r.title, r.desc, r.body.why, r.body.equiv, r.body.example, r.body.note].some((x) => x?.toLowerCase().includes(s))) : rows;
  }, [filter, q, others]);
  const otherPicked = filter.startsWith(OTHER_PREFIX);

  return (
    <section class="learn-section">
      <p class="sub">
        記号やキーワード、設定ファイルのキーの書き方。JavaScript・TypeScript のほかに、シェル・Python・Dockerfile・SQL・YAML などもあります。コードの記号にマウスを置いても、同じ説明が出ます。
      </p>
      <div class="learn-form">
        <input value={q} placeholder="書き方や記号で探す（例: ?.、async、分割代入、healthcheck）" onInput={(e) => setQ(e.currentTarget.value)} />
      </div>
      {!q.trim() && (
        <div class="segmented inline" role="group" aria-label="言語">
          {(Object.keys(FILTERS) as Filter[]).map((f) => (
            <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {FILTERS[f]}
            </button>
          ))}
        </div>
      )}
      {!q.trim() && others.length > 0 && (
        <div class="segmented inline syn-others" role="group" aria-label="ほかの言語・設定ファイル">
          <small>ほかの言語・設定ファイル:</small>
          {others.map((g) => (
            <button key={g.label} aria-pressed={filter === OTHER_PREFIX + g.label} onClick={() => setFilter(OTHER_PREFIX + g.label)}>
              {g.label} <small>{Object.keys(g.entries).length}</small>
            </button>
          ))}
        </div>
      )}
      {(q.trim() || !otherPicked) && (
      <p class="sub syn-legend">
        <small class="badge syn-lang lang-js">JS</small> JavaScript の文法（TypeScript でもそのまま使う）{" "}
        <small class="badge syn-lang lang-ts">TS</small> TypeScript だけ（型のため）{" "}
        <small class="badge syn-lang lang-react">React</small> React の画面の書き方
      </p>
      )}
      {q.trim() && (
        <p class="sub">
          「{q.trim()}」を、すべての言語から探した結果: {list.length} 件
        </p>
      )}
      {!list.length && <p class="sub">見つかりません。</p>}
      {list.map(({ key, title, desc, e, body, group, file }) => (
        <details
          key={key}
          id={`syn-${key}`}
          class="syn-item"
          open={openKeys.has(key)}
          onToggle={(ev) => {
            const open = (ev.currentTarget as HTMLDetailsElement).open;
            setOpenKeys((s) => {
              const n = new Set(s);
              if (open) n.add(key);
              else n.delete(key);
              return n;
            });
          }}
        >
          <summary>
            <strong>{title}</strong> {e ? <LangBadge e={e} /> : q.trim() && <small class="badge syn-group">{group}</small>}
            {!!usage?.syntax[key] && <small class="syn-used">このリポジトリで {usage.syntax[key].total} か所</small>}
            <div class="syn-desc">{desc}</div>
          </summary>
          <SyntaxEntryBody e={body} file={file} />
          {openKeys.has(key) && !!usage?.syntax[key] && (
            <div class="syn-body">
              <h5>このリポジトリでの使用例</h5>
              <Examples list={usage.syntax[key].examples} total={usage.syntax[key].total} />
            </div>
          )}
          <AskAbout page="home" label={`文法の早見表「${title}」`} text={[title, desc, body.why, body.example, body.note].filter(Boolean).join("\n")} />
        </details>
      ))}
    </section>
  );
}
