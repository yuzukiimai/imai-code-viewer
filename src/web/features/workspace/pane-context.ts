// 今描いているペイン（分割した 1 つ）。キー操作（⌘F など）は、選んでいるペインの画面だけが受ける。
import { createContext } from "preact";
import { useContext } from "preact/hooks";

export type PaneCtx = { id: string; focused: boolean };

/** ペインの外（分けていないとき）は、選んでいるものとして扱う */
export const PaneContext = createContext<PaneCtx>({ id: "", focused: true });
export const usePane = () => useContext(PaneContext);
