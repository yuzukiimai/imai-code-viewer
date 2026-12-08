// プロジェクトの画面の中で共通に使うもの。props で深く渡さずに済むよう、context で配る。
import { createContext } from "preact";
import type { ChangedFile } from "../../../shared/types.ts";
import { useContext } from "preact/hooks";
import type { useNav } from "../nav/useNav.ts";
import type { ProjectData } from "./useProjectData.ts";
import type { FeatureState } from "../feature-scope/useFeatures.ts";
import type { TermIndex } from "../../lib/term-links.ts";

export type WorkspaceCtx = ProjectData &
  FeatureState & {
  id: string;
  fileSet: Set<string>;
  /** ファイルのあるフォルダ（Markdown のフォルダへのリンクに使う） */
  dirSet: Set<string>;
  /** 比べる元から変わったファイル（パス → 中身） */
  changedFiles: Map<string, ChangedFile>;
  /** replace: 履歴を増やさない（行を選んだだけのとき） */
  openFile: (path: string, lines?: { start: number; end: number } | null, opts?: { replace?: boolean }) => void;
  /** 機能の地図を開く（機能の id。all: 全部の機能の地図、join: 全部つないだ地図、join-lite: 起動の入口の線なし） */
  openMap: (which: string) => void;
  /** 再生しているコードツアーと、そのステップ。null なら再生していない */
  tourPlay: TourPlay | null;
  playTour: (p: TourPlay | null) => void;
  /** 定義へ移動・参照（features/nav/useNav.ts） */
  nav: ReturnType<typeof useNav>;
  /** 文法の早見表を開き、その項目へ移る */
  openCheatSheet: (key: string) => void;
  /** 早見表で開く項目（openCheatSheet で決まる） */
  cheatFocus: string | null;
  /** 説明の中の言葉から、前提知識・用語集へリンクするための索引（lib/term-links.ts） */
  termIndex: TermIndex;
  /** 前提知識・用語集の項目を開く（ホームのその欄へ移る） */
  openTerm: (kind: "primer" | "glossary", id: string) => void;
  /** 開く前提知識・用語集の項目（openTerm で決まる） */
  termFocus: { kind: "primer" | "glossary"; id: string } | null;
};

export type TourPlay = { id: string; step: number };

export const WorkspaceContext = createContext<WorkspaceCtx | null>(null);

export function useWorkspace(): WorkspaceCtx {
  const v = useContext(WorkspaceContext);
  if (!v) throw new Error("WorkspaceContext の外で使われています");
  return v;
}
