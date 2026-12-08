// 1 つのプロジェクトの、自分用のメモ。ファイルの行（範囲）に付け、notes.json に保存する。
// コードが変わったら、質問と同じ仕組み（anchoring/anchor.ts）で行を付け直す。
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { NewNoteBody, Note, ServerEvent } from "../../shared/types.ts";
import { createAnchorDeps, reanchor } from "../anchoring/anchor.ts";
import type { FileSource } from "../files/file-source.ts";
import { HttpError } from "../http/respond.ts";
import { readJsonFile, writeJsonFile } from "../store/json-file.ts";

const MAX_TEXT = 5000;
const now = () => new Date().toISOString();

export type NoteServiceDeps = {
  root: string;
  isGit: boolean;
  dataDir: string;
  files: FileSource;
  emit: (e: ServerEvent) => void;
};

export function createNoteService(deps: NoteServiceDeps) {
  const file = join(deps.dataDir, "notes.json");
  let notes = readJsonFile<Note[]>(file, []);
  const anchorDeps = createAnchorDeps(deps.files, deps.root, deps.isGit);

  const save = () => {
    writeJsonFile(file, notes);
    deps.emit({ type: "notes-changed" });
  };
  const find = (id: string) => {
    const n = notes.find((x) => x.id === id);
    if (!n) throw new HttpError(404, "メモがありません");
    return n;
  };
  const cleanText = (v: unknown) => {
    const t = String(v ?? "").trim();
    if (!t) throw new HttpError(400, "メモが空です");
    return t.slice(0, MAX_TEXT);
  };

  return {
    /** 一覧を返す。コードが変わっていたら、先に行を付け直す */
    list(): Note[] {
      let changed = false;
      for (const n of notes) changed = reanchor(n, anchorDeps) || changed;
      if (changed) save();
      return notes;
    },
    create(body: NewNoteBody): Note {
      const text = cleanText(body.text);
      const r = deps.files.read(String(body.path ?? ""));
      if ("error" in r) throw new HttpError(r.status, r.error);
      const lines = r.text.split("\n");
      const num = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : d);
      const startLine = Math.max(1, Math.min(num(body.startLine, 1), lines.length));
      const endLine = Math.max(startLine, Math.min(num(body.endLine ?? startLine, startLine), lines.length));
      const note: Note = {
        id: randomUUID(),
        path: String(body.path),
        startLine,
        endLine,
        snippet: lines.slice(startLine - 1, endLine).join("\n"),
        text,
        createdAt: now(),
      };
      notes.push(note);
      save();
      return note;
    },
    update(id: string, body: { text?: unknown; resolved?: unknown }): Note {
      const n = find(id);
      if (body.text !== undefined) {
        n.text = cleanText(body.text);
        n.updatedAt = now();
      }
      if (body.resolved !== undefined) {
        if (body.resolved) n.resolved = now();
        else delete n.resolved;
      }
      save();
      return n;
    },
    remove(id: string) {
      const n = find(id);
      notes = notes.filter((x) => x !== n);
      save();
    },
  };
}

export type NoteService = ReturnType<typeof createNoteService>;
