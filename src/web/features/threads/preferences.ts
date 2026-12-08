// 質問欄で選んだモデルと回答の長さ。ブラウザに覚えさせ、次も同じものから始める。
// 開いているほかの質問欄・資料を作る欄も、同じものにそろえる。
import type { AnswerLength } from "../../../shared/types.ts";
import { useStored } from "../../lib/stored.ts";

const KEY = "icv.askPrefs";

export type AskPrefs = { model: string; length: AnswerLength };

function load(raw: string | null): AskPrefs {
  try {
    const v = JSON.parse(raw ?? "{}");
    return { model: typeof v.model === "string" ? v.model : "", length: ["short", "normal", "detail"].includes(v.length) ? v.length : "normal" };
  } catch {
    return { model: "", length: "normal" };
  }
}

export function useAskPrefs(): [AskPrefs, (p: AskPrefs) => void] {
  return useStored(KEY, load, (p) => JSON.stringify(p));
}
