// 1 つのプロジェクトの、読んだ記録。読み終えたファイルに付ける印で、reads.json に保存する。
import { join } from "node:path";
import type { Reads, ServerEvent } from "../../shared/types.ts";
import type { FileSource } from "../files/file-source.ts";
import { HttpError } from "../http/respond.ts";
import { readJsonFile, writeJsonFile } from "../store/json-file.ts";

export function createReadService(deps: { dataDir: string; files: FileSource; emit: (e: ServerEvent) => void }) {
  const file = join(deps.dataDir, "reads.json");
  const reads = readJsonFile<Reads>(file, {});
  return {
    list: (): Reads => reads,
    set(path: string, read: boolean): Reads {
      if (!deps.files.has(path)) throw new HttpError(404, "このフォルダのファイルではありません");
      if (read) reads[path] = new Date().toISOString();
      else delete reads[path];
      writeJsonFile(file, reads);
      deps.emit({ type: "reads-changed" });
      return reads;
    },
    /** 印を全部外す（ツリーの「チェックを全部外す」） */
    clear(): Reads {
      for (const k of Object.keys(reads)) delete reads[k];
      writeJsonFile(file, reads);
      deps.emit({ type: "reads-changed" });
      return reads;
    },
  };
}

export type ReadService = ReturnType<typeof createReadService>;
