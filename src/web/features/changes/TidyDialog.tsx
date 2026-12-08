// 片付け: 取り出した PR/MR・ブランチを、まとめて選んで消す。
// 「フォルダを片付ける」は取り出したフォルダだけを消す（質問・メモは残り、また開けば出てくる）。
// 「すべて消す」は質問・メモ・読んだ記録・日本語訳も消す（元に戻せない）。
// いま見ているものは最後に消し、消したら元のフォルダに戻る。
import { useEffect, useState } from "preact/hooks";
import type { ProjectInfo } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";

type Props = {
  items: ProjectInfo[];
  /** 開いている PR/MR の番号（無いものは merge か close が済んだもの） */
  openNumbers: Set<number>;
  currentId: string;
  parentId: string;
  onChanged: () => Promise<void>;
  onClose: () => void;
};

export function TidyDialog({ items, openNumbers, currentId, parentId, onChanged, onClose }: Props) {
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  }, []);

  const closedReq = (c: ProjectInfo) => c.checkout?.kind === "request" && !openNumbers.has(c.checkout.number ?? 0);
  const select = (f: (c: ProjectInfo) => boolean) => setChecked(new Set(items.filter(f).map((c) => c.id)));

  const run = async (purge: boolean) => {
    const ids = items.map((c) => c.id).filter((id) => checked.has(id));
    if (!ids.length) return setMsg("消すものにチェックを付けてください");
    if (purge && !confirm(`${ids.length} 個の PR/MR・ブランチの、質問・メモ・読んだ記録・日本語訳も、すべて消します。元に戻せません。よいですか？`)) return;
    setBusy(true);
    setMsg(`片付けています…（${ids.length} 個）`);
    // いま見ているものは最後に（消したら元のフォルダに戻るので）
    const order = [...ids.filter((id) => id !== currentId), ...ids.filter((id) => id === currentId)];
    const errors: string[] = [];
    for (const id of order) {
      try {
        await api.removeCheckout(id, purge);
      } catch (e) {
        errors.push(`${items.find((c) => c.id === id)?.checkout?.label ?? id}: ${(e as Error).message}`);
      }
    }
    setBusy(false);
    if (order.includes(currentId) && !errors.length) {
      setMsg("片付けました。いま見ていたものも消したので、元のフォルダに戻ります…");
      setTimeout(() => (location.href = `/p/${encodeURIComponent(parentId)}`), 900);
      return;
    }
    setChecked(new Set());
    await onChanged();
    setMsg(errors.length ? `うまくいかなかったもの: ${errors.join(" / ")}` : `${order.length} 個を${purge ? "、質問・メモも含めて消しました" : "片付けました（質問・メモは残っています）"}`);
  };

  return (
    <div class="tidy-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div class="tidy" role="dialog" aria-label="片付け">
        <div class="tidy-head">
          <b>片付け</b>
          <span class="spacer" />
          <button class="link" onClick={onClose} title="閉じる（Esc）">
            ✕
          </button>
        </div>
        <p class="sub">
          消したいものにチェックを付けて、下のボタンを 1 回押します。<b>フォルダを片付ける</b>は、取り出したコードのフォルダだけを消します（質問・メモは残り、また開けば出てくる）。<b>すべて消す</b>は、質問・メモ・読んだ記録・日本語訳も消します（元に戻せない）。
        </p>
        <div class="tidy-sel">
          <button class="link" onClick={() => select(() => true)}>
            すべて選ぶ
          </button>
          <button class="link" onClick={() => select(closedReq)} title="開いている PR/MR の一覧に無いもの（merge や close が済んだもの）">
            開いていない PR/MR を選ぶ
          </button>
          <button class="link" onClick={() => setChecked(new Set())}>
            選ぶのをやめる
          </button>
        </div>
        <div class="tidy-list">
          {items.length === 0 && <p class="empty">片付けるものはありません。</p>}
          {items.map((c) => {
            const co = c.checkout!;
            return (
              <label key={c.id} class="tidy-row">
                <input
                  type="checkbox"
                  checked={checked.has(c.id)}
                  onChange={(e) => {
                    const s = new Set(checked);
                    if (e.currentTarget.checked) s.add(c.id);
                    else s.delete(c.id);
                    setChecked(s);
                  }}
                />
                <span class="tidy-name">
                  <code>{co.label}</code> {co.title ?? ""}
                  {closedReq(c) && <small class="sub">（開いていない PR/MR。merge か close 済み）</small>}
                </span>
                <small class="sub">{[c.missing ? "フォルダは片付け済み" : "フォルダあり", c.id === currentId ? "いま見ている" : ""].filter(Boolean).join(" · ")}</small>
              </label>
            );
          })}
        </div>
        <div class="tidy-btns">
          <button disabled={busy} onClick={() => run(false)}>
            選んだもののフォルダを片付ける
          </button>
          <button class="danger" disabled={busy} onClick={() => run(true)}>
            選んだものを、質問・メモもすべて消す
          </button>
        </div>
        {msg && <p class="sub tidy-msg">{msg}</p>}
      </div>
    </div>
  );
}
