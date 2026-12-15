// 開いたフォルダ（プロジェクト）の一覧。
// 一覧は <dataHome>/projects.json、各プロジェクトのデータは <dataHome>/projects/<id>/ に置く。
// id はフォルダの名前と、場所のハッシュから作る（同じ名前の別のフォルダと混ざらないように）。
import { createHash } from "node:crypto";
import { existsSync, realpathSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import type { CheckoutInfo, ProjectInfo } from "../../shared/types.ts";
import { readJsonFile, writeJsonFile } from "../store/json-file.ts";

export function projectIdOf(root: string): string {
  const slug = basename(root).toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "folder";
  const hash = createHash("sha256").update(root).digest("hex").slice(0, 8);
  return `${slug}-${hash}`;
}

export function createRegistry(dataHome: string) {
  const file = join(dataHome, "projects.json");
  let items = readJsonFile<ProjectInfo[]>(file, []);
  const save = () => writeJsonFile(file, items);

  return {
    dataDirOf: (id: string) => join(dataHome, "projects", id),
    /** フォルダを選ぶ画面に出すもの。取り出した PR/MR・ブランチ（子）は出さない */
    list: (): ProjectInfo[] => items.filter((p) => !p.parentId).sort((a, b) => b.lastOpenedAt.localeCompare(a.lastOpenedAt)),
    /** あるプロジェクトから取り出した PR/MR・ブランチ。フォルダを消したものには missing を付ける */
    children: (parentId: string): ProjectInfo[] =>
      items
        .filter((p) => p.parentId === parentId)
        .map((p) => (existsSync(p.root) ? p : { ...p, missing: true }))
        .sort((a, b) => b.lastOpenedAt.localeCompare(a.lastOpenedAt)),
    get: (id: string) => items.find((p) => p.id === id),
    /** 子も含めた全部 */
    all: (): ProjectInfo[] => items,
    /**
     * フォルダを一覧に足す（あれば開いた日時を新しくする）。
     * child を渡すと、取り出した PR/MR・ブランチとして登録する（名前は「元の名前 ラベル」）
     */
    open(path: string, isGit: boolean, child?: { parentId: string; parentName: string; checkout: CheckoutInfo }): ProjectInfo {
      const abs = resolve(path);
      if (!existsSync(abs) || !statSync(abs).isDirectory()) throw Object.assign(new Error("フォルダが見つかりません"), { status: 400 });
      const root = realpathSync(abs);
      const id = projectIdOf(root);
      const info: ProjectInfo = {
        id,
        name: child ? `${child.parentName} ${child.checkout.label}` : basename(root),
        root,
        isGit,
        lastOpenedAt: new Date().toISOString(),
        ...(child ? { parentId: child.parentId, checkout: child.checkout } : {}),
      };
      items = [info, ...items.filter((p) => p.id !== id)];
      save();
      return info;
    },
    /** 一覧から外す（保存した質問などは消さない） */
    forget(id: string) {
      items = items.filter((p) => p.id !== id);
      save();
    },
  };
}

export type Registry = ReturnType<typeof createRegistry>;
