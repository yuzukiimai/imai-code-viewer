// 解決済みにしないで畳んだ質問・メモ（札の id）。ブラウザに覚えさせ、ファイルを開き直しても畳んだままにする。
// 札へ移るとき（focusCard）は開く。
import { setStored, useStored } from "./stored.ts";

const KEY = "icv.folded";
/** 覚えておく数（古いものから消す） */
const MAX = 2000;

const read = (raw: string | null): string[] => {
  try {
    const v = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
};

/** その札を畳んでいるか */
export function useFolded(id: string): [boolean, (v: boolean) => void] {
  const [list, setList] = useStored(KEY, read, (v) => JSON.stringify(v));
  const set = (v: boolean) => {
    const cur = read(localStorage.getItem(KEY)).filter((x) => x !== id);
    setList(v ? [...cur, id].slice(-MAX) : cur);
  };
  return [list.includes(id), set];
}

/** 部品の外から開く（札へ移るとき） */
export function unfold(id: string) {
  const cur = read(localStorage.getItem(KEY));
  if (cur.includes(id)) setStored(KEY, JSON.stringify(cur.filter((x) => x !== id)));
}
