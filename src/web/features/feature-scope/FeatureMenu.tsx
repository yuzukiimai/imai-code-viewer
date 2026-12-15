// ツリーの上の「機能で絞る ▾」と「読む順」。
// - 機能を選ぶと、ツリーがその機能のファイルだけになる。種類ごとに、どう集めたかの説明を見出しに出す
// - 読む順: 置き場所の順 → 入口からの近さ。テストは最後に実例として。「次に読む」で、まだ読んでいない最初のファイルへ
// - データの流れ: 絞っている機能が送る・受け取る流れと、相手の機能
// - ツリーの上の説明: 「〇〇 のファイルだけ（N 個）」と、起動の入口ならコマンド・起動の流れ・登録する URL、
//   画面なら呼ぶ api、テーブルなら読み書きしている所・使う機能・出てくる画面（押すとそれで絞り直す）
// - 地図（features/feature-map）を開くボタン: 一覧の上（全部の地図・つないだ地図）、読む順（この機能）、この変更が効くところ
import { fileKind } from "../../../shared/file-kind.ts";
import { useEffect, useRef, useState } from "preact/hooks";
import { useStored } from "../../lib/stored.ts";
import { useWorkspace } from "../workspace/context.ts";
import { nextUnread } from "./useFeatures.ts";

export function FeatureMenu() {
  const ws = useWorkspace();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    // コードが変わったかもしれないので、開くたびに読み直す
    ws.reloadFeatures();
    const onDown = (e: MouseEvent) => !boxRef.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("mousedown", onDown);
    addEventListener("keydown", onKey);
    return () => {
      removeEventListener("mousedown", onDown);
      removeEventListener("keydown", onKey);
    };
  }, [open]);

  const list = ws.featureList ?? [];
  const s = q.trim().toLowerCase();
  const shown = s ? list.filter((f) => `${f.kindLabel} ${f.name}`.toLowerCase().includes(s)) : list;
  // 並びは 起動 → profile の機能（api・ワーカーなど）→ テーブル → 画面
  const KIND_RANK: Record<string, number> = { start: 0, table: 8, screen: 9 };
  const kinds = [...new Map(shown.map((f) => [f.kind, f])).values()].sort((a, b) => (KIND_RANK[a.kind] ?? 5) - (KIND_RANK[b.kind] ?? 5));
  const pick = (id: string | null) => {
    ws.setFeature(id);
    setOpen(false);
    setQ("");
  };

  return (
    <div class="related-menu feature-menu" ref={boxRef}>
      <button
        class={`link ${ws.feature ? "on" : ""}`}
        aria-expanded={open}
        title="機能を選ぶと、ツリーがその機能のファイルだけになる"
        onClick={() => setOpen(!open)}
      >
        {ws.feature ? `機能: ${ws.feature.kindLabel} ${ws.feature.name} ▾` : "機能で絞る ▾"}
      </button>
      {open && (
        <div class="related-pop feature-pop">
          <h3>機能を選ぶ（ツリーをその機能のファイルだけにする）</h3>
          {list.length > 0 && (
            <div class="feature-maps">
              <button class="link" onClick={() => (setOpen(false), ws.openMap("all"))}>
                全部の機能の地図 ▸
              </button>
              <button class="link" onClick={() => (setOpen(false), ws.openMap("join"))}>
                全部つないだ 1 枚の地図 ▸
              </button>
            </div>
          )}
          {ws.feature && (
            <button class="related-item" onClick={() => pick(null)}>
              すべてのファイルに戻す
            </button>
          )}
          {!ws.featureList && !ws.featureError && <p class="sub">読み込んでいます…</p>}
          {ws.featureError && <p class="error">機能の一覧を読めませんでした: {ws.featureError}</p>}
          {ws.featureList && !list.length && (
            <p class="sub">
              機能が見つかりません。<code>features/</code>・<code>modules/</code> のフォルダが無いときは、profile.json の <code>features</code> に決まりを書いてください（README の「プロジェクトごとの設定」）。
            </p>
          )}
          {list.length > 8 && (
            <input class="outline-filter" placeholder="絞り込み" spellcheck={false} autoFocus value={q} onInput={(e) => setQ(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && !e.isComposing && shown[0] && pick(shown[0].id)} />
          )}
          {kinds.map((k) => (
            <div key={k.kind}>
              <div class="feature-kind">
                <b>{k.kindLabel}</b> <small>{k.kindDesc}</small>
              </div>
              <ul class="related-list">
                {shown
                  .filter((f) => f.kind === k.kind)
                  .map((f) => (
                    <li key={f.id}>
                      <button class="related-item" onClick={() => pick(f.id)}>
                        <span class="oname">
                          {ws.feature?.id === f.id ? "✓ " : ""}
                          {f.name}
                        </span>
                        <small class="sub">{f.files.length} ファイル</small>
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** ボタンに出す機能の名前（api の機能は名前だけ、ほかは「ワーカー 〇〇」「画面 /x」） */
function featLabel(x: { kind: string; kindLabel: string; name: string } | undefined, id: string) {
  if (!x) return id.replace(/^\w+:/, "");
  return x.kind === "api" ? x.name : `${x.kindLabel.replace(/の機能$/, "").trim()} ${x.name}`;
}

/** 機能の id から、押すとそれで絞り直すボタン */
function FeatButton({ id }: { id: string }) {
  const ws = useWorkspace();
  const x = ws.featureList?.find((f) => f.id === id);
  return (
    <button class="link" title="ツリーをこの機能で絞る" onClick={() => ws.setFeature(id)}>
      {featLabel(x, id)} ▸
    </button>
  );
}

/** ツリーの上の「読む順」と、絞っている機能の説明。count はツリーに出しているファイルの数 */
export function ReadOrder({ current, count, changedOnly }: { current: string | null; count: number; changedOnly: boolean }) {
  const ws = useWorkspace();
  const [open, setOpen] = useStored("icv.readOrderOpen", (raw) => raw === "1", (v) => (v ? "1" : "0"));
  const f = ws.feature;
  if (!f) return null;
  const order = f.order.filter((o) => ws.fileSet.has(o.path));
  const done = order.filter((o) => ws.reads[o.path]).length;
  const next = nextUnread(f, ws.reads, ws.fileSet);
  const short = (p: string) => p.split("/").at(-1) ?? p;
  let sec = "";
  return (
    <div class="read-order">
      <div class="feat-note">
        <button class="mini" title="この機能のアーキテクチャを 1 枚の図にして、タブで開く" onClick={() => ws.openMap(f.id)}>
          地図を開く ▸
        </button>{" "}
        {f.kindLabel} <b>{f.name}</b> のファイルだけ（{count} 個{changedOnly ? "。そのうち変わったもの" : ""}）。フォルダは
        {f.kind === "table" ? "奥（テーブルの定義）から入口の順" : "入口から奥の順"}に並ぶ
      </div>
      {order.length > 0 && (
      <div class="ro-head">
        <b>読む順</b>{" "}
        <small class="sub">
          {order.length} 個中 {done} 個読んだ
        </small>{" "}
        {next ? (
          <button class="mini" title={next.path} onClick={() => ws.openFile(next.path)}>
            次に読む: {next.path.split("/").at(-1)} ▸
          </button>
        ) : (
          <small class="sub">✓ ぜんぶ読んだ</small>
        )}
      </div>
      )}
      {order.length > 0 && (
      <details open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>
          {f.kind === "table"
            ? "一覧を見る（奥（テーブルの定義・DB）から入口へ。区切りの中は奥に近い順。テストは最後に実例として）"
            : "一覧を見る（置き場所の順に、区切りの中は入口に近い順。テストは最後に実例として）"}
        </summary>
        <ol>
          {order.map((o, i) => {
            const head = o.sec !== sec ? <li class="ro-sec">{(sec = o.sec)}</li> : null;
            return (
              <>
                {head}
                <li class={`ro-item ${o.path === current ? "on" : ""} ${ws.reads[o.path] ? "read" : ""}`}>
                  <span class="ro-n">{i + 1}</span>
                  <button class="link" title={o.path} onClick={() => ws.openFile(o.path)}>
                    {o.path.split("/").at(-1)}
                  </button>
                  {ws.reads[o.path] && <span class="read-mark">✓</span>}
                </li>
              </>
            );
          })}
        </ol>
      </details>
      )}
      {f.start && (
        <div class="ro-flows">
          <b>動かすコマンド</b>
          <ul>
            {f.start.hows.map((h) => (
              <li key={`${h.file}:${h.line}`}>
                <button class="link" title={`${h.file}:${h.line}`} onClick={() => ws.openFile(h.file, { start: h.line, end: h.line })}>
                  {h.label}
                </button>
              </li>
            ))}
          </ul>
          <b>起動の流れ</b>
          <ul>
            {f.start.chain.map((c) => (
              <li key={c.path}>
                <button class="link" title={c.path} onClick={() => ws.openFile(c.path)}>
                  {short(c.path)}
                </button>
                {c.role && <small class="sub"> {c.role}</small>}
              </li>
            ))}
          </ul>
          {f.start.mounts.length > 0 && (
            <>
              <b>{f.start.mounts.every((m) => m.screen) ? "登録する画面" : "登録する URL"}</b> <small class="sub">（{short(f.start.mounts[0]!.at)}）</small>
              <ul>
                {f.start.mounts.map((m) => (
                  <li key={`${m.at}:${m.line}:${m.prefix}`}>
                    <button class="link" title={`${m.at}:${m.line}`} onClick={() => ws.openFile(m.at, { start: m.line, end: m.line })}>
                      <code>{m.prefix || "/"}</code>
                    </button>{" "}
                    {m.feature ? <>→ <FeatButton id={m.feature} /></> : <small class="sub">{m.file}</small>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {f.calls && (
        <div class="ro-flows">
          {f.calls.length ? (
            <>
              <b>{f.kind === "screen" ? "この画面" : "この機能"}が呼ぶ api</b> <small class="sub">（受けるファイルと、その先の service・domain なども入れている）</small>
              <ul>
                {f.calls.map((c) => (
                  <li key={`${c.method} ${c.url}`}>
                    <code>
                      {c.method} {c.url}
                    </code>
                    {c.kind && <small class="sub"> {c.kind}</small>}{" "}
                    {c.feature ? (
                      <FeatButton id={c.feature} />
                    ) : (
                      c.file && (
                        <button class="link" title={c.file} onClick={() => ws.openFile(c.file!)}>
                          → {c.file.split("/").slice(-2).join("/")}
                        </button>
                      )
                    )}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <span class="sub">この画面は api を呼んでいない</span>
          )}
        </div>
      )}
      <FeatureFlows />
      {f.table && (
        <div class="ro-flows">
          {f.table.comment && <p class="sub">{f.table.comment}</p>}
          <b>読み書きしている所</b>
          <ul>
            {f.table.users.map((u) => (
              <li key={u.path}>
                <button class="link" title={u.path} onClick={() => ws.openFile(u.path)}>
                  {ws.layout.shortPath(u.path)}
                </button>{" "}
                <small class="sub">{u.ops.length ? u.ops.join("・") : "定義を参照するだけ"}</small>
                {u.methods.length > 0 && (
                  <div>
                    {u.methods.map((m, i) => (
                      <small key={`${m.name}:${m.line}`}>
                        {i > 0 && "、"}
                        <button class="link" title={`${u.path}:${m.line}`} onClick={() => ws.openFile(u.path, { start: m.line, end: m.line })}>
                          {m.name}()
                        </button>{" "}
                        {m.ops.join("・")}
                      </small>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {f.table.feats.length > 0 && (
            <div>
              使っている機能:{" "}
              {f.table.feats.map((id) => (
                <FeatButton key={id} id={id} />
              ))}
            </div>
          )}
          <div>
            {f.table.screens.length ? (
              <>
                出てくる画面:{" "}
                {f.table.screens.map((id) => (
                  <FeatButton key={id} id={id} />
                ))}
              </>
            ) : (
              <span class="sub">これを出す画面は無い</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** 絞っている機能が送る・受け取るデータの流れと、相手の機能（押すとそれで絞り直す） */
function FeatureFlows() {
  const ws = useWorkspace();
  const f = ws.feature;
  if (!f || !ws.signals || !ws.featureList) return null;
  const fs = new Set(f.files);
  const featsOf = (files: string[]) => ws.featureList!.filter((x) => x.id !== f.id && x.kind !== "table" && files.some((y) => x.files.includes(y)));
  const rows = ws.signals.flatMap((x) => {
    const sendFiles = [...x.senders, ...x.sends.map((s) => s.file)];
    const recvFiles = [...x.receivers, ...x.receives.map((s) => s.file)];
    const out: { x: typeof x; send: boolean; other: typeof ws.featureList }[] = [];
    if (sendFiles.some((y) => fs.has(y))) out.push({ x, send: true, other: featsOf(recvFiles) });
    if (recvFiles.some((y) => fs.has(y))) out.push({ x, send: false, other: featsOf(sendFiles) });
    return out;
  });
  if (!rows.length) return null;
  return (
    <div class="ro-flows">
      <b>データの流れ</b> <small class="sub">（import の外のつながり）</small>
      <ul>
        {rows.map((r) => (
          <li key={`${r.x.id}${r.send}`}>
            {r.send ? "送る" : "受け取る"}: <span class="sigtag">{r.x.label}</span>
            {r.other!.length > 0 && (
              <>
                {" "}
                {r.send ? "→" : "←"}{" "}
                {r.other!.slice(0, 4).map((o) => (
                  <button class="link" title="ツリーをこの機能で絞る" onClick={() => ws.setFeature(o.id)}>
                    {featLabel(o, o.id)}
                  </button>
                ))}
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 「変更」タブの「この変更が効くところ」: 変わったファイル（消したもの・テストを除く）が入っている機能と、どの機能にも入っていない変更 */
export function ChangeImpact() {
  const ws = useWorkspace();
  const [open, setOpen] = useStored("icv.changeImpactOpen", (raw) => raw !== "0", (v) => (v ? "1" : "0"));
  const list = ws.featureList;
  const isTest = (f: string) => /\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)(__tests__|tests?)\//.test(f);
  const changed = [...ws.changedFiles.values()].filter((f) => f.status !== "deleted" && !isTest(f.path)).map((f) => f.path);
  // 並びは 画面 → profile の機能（api・ワーカーなど）→ テーブル → 起動、同じ種類の中は変わったファイルの多い順
  const KIND_RANK: Record<string, number> = { screen: 0, table: 8, start: 9 };
  const feats = (list ?? [])
    .map((x) => ({ x, files: x.files.filter((f) => changed.includes(f)) }))
    .filter((r) => r.files.length)
    .sort((a, b) => (KIND_RANK[a.x.kind] ?? 5) - (KIND_RANK[b.x.kind] ?? 5) || b.files.length - a.files.length || a.x.name.localeCompare(b.x.name));
  const inFeat = new Set((list ?? []).flatMap((x) => x.files));
  // どの機能にも入っていない変更は、コードだけ数える（設定・文書などは出さない）
  const loose = changed.filter((f) => !inFeat.has(f) && fileKind(f) === "code");
  const short = (f: string) => f.split("/").at(-1) ?? f;
  // データの流れ: 変わったファイルが、送る側・受け取る側のどちらにいるか
  const sigs = (ws.signals ?? []).flatMap((x) => {
    const send = [...new Set([...x.senders, ...x.sends.map((s) => s.file)])].filter((f) => changed.includes(f));
    const recv = [...new Set([...x.receivers, ...x.receives.map((s) => s.file)])].filter((f) => changed.includes(f));
    return send.length || recv.length ? [{ x, send, recv }] : [];
  });
  return (
    <details class="chg-impact" open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>
        この変更が効くところ {list && <small class="sub">（機能 {feats.length}{sigs.length ? `・データの流れ ${sigs.length}` : ""}）</small>}
      </summary>
      {!list ? (
        <p class="sub">{ws.featureError ? `機能の一覧を読めませんでした: ${ws.featureError}` : "読み込んでいます…"}</p>
      ) : !list.length ? (
        <p class="sub">機能が見つかりません（profile.json の features で決める）。</p>
      ) : (
        <>
          {feats.length ? (
            <>
              <p class="sub">変わったファイルが入っている機能（{feats.length} 個）。テストだけの変更は数えない。押すと、ツリーをその機能で絞る。</p>
              <ul class="impact-list">
                {feats.map((r) => (
                  <li key={r.x.id}>
                    <button class="link" title="ツリーをこの機能で絞る" onClick={() => ws.setFeature(r.x.id)}>
                      <small>{r.x.kindLabel}</small> <b>{r.x.name}</b>
                    </button>{" "}
                    <small class="sub" title={r.files.join("\n")}>
                      変更 {r.files.length} ファイル（{r.files.slice(0, 3).map(short).join("・")}
                      {r.files.length > 3 ? "…" : ""}）
                    </small>{" "}
                    <button class="mini" title="この機能の地図を開く（変わったファイルのある区切りは太い橙の枠）" onClick={() => ws.openMap(r.x.id)}>
                      地図 ▸
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p class="sub">変わったファイルが入っている機能はありません。</p>
          )}
          {sigs.length > 0 && (
            <>
              <p class="sub">変わったファイルが関わるデータの流れ（{sigs.length} 個）。送る側だけ・受け取る側だけを変えたときは、相手の側も読んで、形が合っているかを確かめる。</p>
              <ul class="impact-list">
                {sigs.map((r) => (
                  <li key={r.x.id}>
                    <span class="sigtag">{r.x.label}</span>{" "}
                    <small class="sub">
                      {([["送る側", r.send], ["受け取る側", r.recv]] as const)
                        .filter(([, fs]) => fs.length)
                        .map(([k, fs], i) => (
                          <>
                            {i > 0 && " ／ "}
                            {k}:{" "}
                            {fs.map((f, j) => (
                              <>
                                {j > 0 && "・"}
                                <button class="link" title={f} onClick={() => ws.openFile(f)}>
                                  {short(f)}
                                </button>
                              </>
                            ))}
                          </>
                        ))}
                    </small>
                  </li>
                ))}
              </ul>
            </>
          )}
          {loose.length > 0 && (
            <p class="sub">
              どの機能にも入っていない変更（{loose.length} 個。共通の部品・組み立て役など。使う側が多いものは、名前を右クリックして「参照」で確かめる）:{" "}
              {loose.map((f, i) => (
                <>
                  {i > 0 && "・"}
                  <button class="link" title={f} onClick={() => ws.openFile(f)}>
                    {short(f)}
                  </button>
                </>
              ))}
            </p>
          )}
          <p class="sub">消したファイルは数えていない（機能の一覧は、いまのコードから作るため）。</p>
        </>
      )}
    </details>
  );
}
