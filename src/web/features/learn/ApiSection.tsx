// 組み込み・ライブラリの関数の一覧。このリポジトリで、どれをどこで何回使っているかと、日本語の説明。
// - 出どころ（JavaScript の組み込み・Node.js・ライブラリごと）で絞れる。言葉で探せる
// - 押すと、使っている所の例が開く。例を押すと、その行を開く
// 数え方は server/code/usage.ts（型を使わず、文字で見分ける。名前だけで決めたものには「推定」と出す）
import { useState } from "preact/hooks";
import type { ApiUse, UsageExample } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { focusCard } from "../../lib/focus-card.ts";
import { useStored } from "../../lib/stored.ts";
import { useAskPrefs } from "../threads/preferences.ts";
import { useWorkspace } from "../workspace/context.ts";
import { useUsage } from "./useUsage.ts";

const PAGE = 150;

export function ApiSection() {
  const usage = useUsage();
  // はじめは「JavaScript の組み込み」。選んだものを覚える
  const [originRaw, setOriginRaw] = useStored("icv.apiOrigin", (raw) => raw ?? "js");
  const origin = originRaw || null;
  const setOrigin = (o: string | null) => setOriginRaw(o ?? "");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);
  if (usage === undefined) return <p class="sub">リポジトリを調べています…</p>;
  if (!usage) return <p class="sub">調べられませんでした。</p>;
  if (!usage.apis.length) return <p class="sub">JavaScript・TypeScript のファイルが見つかりません。</p>;
  const s = q.trim().toLowerCase();
  // 言葉で探すときは、全部の出どころから探す
  const list = usage.apis.filter((a) => (s ? `${a.display} ${a.owner}.${a.name} ${a.origin} ${a.ja}`.toLowerCase().includes(s) : !origin || a.origin === origin));
  const cur = origin ? usage.origins.find((o) => o.origin === origin) : null;
  return (
    <section class="learn-section apis">
      <p class="sub">
        このリポジトリで使っている、JavaScript の組み込みの関数と、ライブラリ（import して使う、ほかの人が作った部品）の関数。多く使うものから並べる。押すと、使っている所が開く。
      </p>
      <div class="chips">
        <button class="chip" aria-pressed={!origin} onClick={() => setOrigin(null)}>
          すべて <small>{usage.apis.length}</small>
        </button>
        {usage.origins.map((o) => (
          <button class="chip" aria-pressed={origin === o.origin} title={o.desc} onClick={() => (setOrigin(origin === o.origin ? null : o.origin), setLimit(PAGE))}>
            {o.label} <small>{usage.apis.filter((a) => a.origin === o.origin).length}</small>
          </button>
        ))}
      </div>
      {cur && <p class="sub api-origin">{cur.desc}</p>}
      <input class="primerq" value={q} placeholder="名前や説明で探す（例: map、Promise、z.object、並べ替え）" spellcheck={false} onInput={(e) => (setQ(e.currentTarget.value), setLimit(PAGE))} />
      {!list.length && <p class="sub">見つかりません。</p>}
      {list.slice(0, limit).map((a) => (
        <Item key={a.key} a={a} />
      ))}
      {list.length > limit && (
        <button class="link" onClick={() => setLimit(limit + PAGE)}>
          ほかの {list.length - limit} 件も出す
        </button>
      )}
    </section>
  );
}

function Item({ a }: { a: ApiUse }) {
  const full = a.owner ? `${a.owner}.${a.name}` : a.origin === "js" || a.origin === "node" ? a.name : `${a.origin} の ${a.name}`;
  return (
    <details class="pitem api-item">
      <summary>
        <b class="mono">{a.display}</b>
        <small class="pen">
          {a.originLabel}
          {a.display !== full && ` ・ ${full}`}
        </small>
        <small class="api-count">{a.count} 回</small>
        {a.guess && (
          <small class="badge" title="型を見ずに、名前だけで決めた（同じ名前のほかの関数も入っていることがある）">
            推定
          </small>
        )}
        <div class="pone">{a.ja || "（説明はまだ辞書にない。下の「くわしく聞く」で Claude に聞ける）"}</div>
      </summary>
      <div class="pbody">
        <Examples list={a.examples} />
        {a.examples[0] && <AskApi a={a} />}
      </div>
    </details>
  );
}

/** 「くわしく聞く」: 決まった質問を、使っている所の 1 つ目の行への質問として送り、その行を開く */
function AskApi({ a }: { a: ApiUse }) {
  const ws = useWorkspace();
  const [prefs] = useAskPrefs();
  const [error, setError] = useState("");
  const ask = async () => {
    const e = a.examples[0]!;
    const q = `\`${a.display}\`（${a.originLabel} の ${a.owner ? `${a.owner}.` : ""}${a.name}）について、初心者向けに教えてください。何をするものか、受け取るもの・返すもの、この行ではどう使われているか。`;
    try {
      const t = await api.ask(ws.id, { path: e.path, startLine: e.line, endLine: e.line, question: q, model: prefs.model, length: prefs.length });
      ws.openFile(e.path, { start: e.line, end: e.line });
      focusCard(t.id);
    } catch (err) {
      setError(`送れませんでした: ${(err as Error).message}`);
    }
  };
  return (
    <div class="hbtns">
      <button class="mini" onClick={ask}>
        「{a.display}」を Claude にくわしく聞く
      </button>
      {error && <span class="error">{error}</span>}
    </div>
  );
}

/** 使っている所の例。押すとその行を開く */
export function Examples({ list, total }: { list: UsageExample[]; total?: number }) {
  const ws = useWorkspace();
  return (
    <ul class="usage-ex">
      {list.map((e) => (
        <li>
          <button class="link mono" onClick={() => ws.openFile(e.path, { start: e.line, end: e.line })}>
            {ws.layout.shortPath(e.path)}:{e.line}
          </button>
          <code>{e.text}</code>
        </li>
      ))}
      {total != null && total > list.length && <li class="sub">ほか {total - list.length} か所</li>}
    </ul>
  );
}
