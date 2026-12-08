// まとめて日本語化。日本語訳の無いファイル（訳の古いファイル・変更のあるファイル）を、1 つずつ順に訳す。
// - missing: コード・テスト・設定のファイル（文書・ロックファイルなどは除く）で、訳の無いもの
// - stale: 訳を作ったあとに中身が変わったもの
// - changed: 比べる元から変わったファイルのうち、訳が無いか古いもの（ブランチ・PR/MR を見ているとき）
// - 1 ファイル終わるごとに Claude の使用量（usage.ts）を見て、どちらかの枠が 90% 以上なら止める（訳している途中のファイルは最後まで訳す）
// - 止めたあとは、残りから続ける（訳のあるファイルは飛ばすので、同じファイルを 2 回訳さない）
// - 続けて 2 回失敗したファイル・長すぎる（800 行より多い）ファイル・空のファイルは、自動では訳さない
import { join } from "node:path";
import { fileKind } from "../../shared/file-kind.ts";
import type { JaBatchMode, JaBatchState, JaGrain, ServerEvent } from "../../shared/types.ts";
import type { ChangeService } from "../changes/change-service.ts";
import { usageStore } from "../claude/usage.ts";
import type { Config } from "../config.ts";
import type { FileSource } from "../files/file-source.ts";
import { HttpError } from "../http/respond.ts";
import { readJsonFile, writeJsonFile } from "../store/json-file.ts";
import type { TranslationService } from "./translation-service.ts";

export const BATCH_LIMIT = 0.9;
const MAX_LINES = 800;
const FAIL_MAX = 2;

/** 訳すファイルの種類（shared/file-kind.ts）。文書・画像・ロックファイル・作られたファイルは訳さない */
export function kindOf(path: string): "code" | "test" | "config" | null {
  const k = fileKind(path);
  return k === "code" || k === "test" || k === "config" ? k : null;
}
// 訳し直し（stale）では文書なども入るので、その種類は最後
const rank = (path: string) => {
  const k = kindOf(path);
  return k ? ["code", "test", "config"].indexOf(k) : 3;
};
const order = (a: string, b: string) => rank(a) - rank(b) || a.localeCompare(b);

type Saved = Omit<JaBatchState, "modes" | "counts" | "remaining" | "next" | "usage" | "over" | "limit">;

export type JaBatchDeps = {
  config: Config;
  dataDir: string;
  files: FileSource;
  ja: TranslationService;
  /** 比べる元からの差分（比べる元が無ければ summary が null） */
  changes: Pick<ChangeService, "summary">;
  emit: (e: ServerEvent) => void;
};

export function createJaBatchService(deps: JaBatchDeps) {
  const file = join(deps.dataDir, "ja-batch.json");
  const st = readJsonFile<Saved>(file, { status: "idle", mode: "missing", current: null, done: 0, failed: {}, skipped: {} });
  // サーバーが止まったときに動いていたものは、止めたことにする（ボタンで残りから続けられる）
  if (st.status === "running" || st.status === "stopping") Object.assign(st, { status: "stopped", current: null, reason: "サーバーが止まったため、途中で止まりました" });
  const usage = usageStore(deps.config.dataHome);
  const save = () => {
    writeJsonFile(file, st);
    deps.emit({ type: "ja-batch-changed" });
  };

  async function changedPaths(): Promise<string[]> {
    const s = await deps.changes.summary().catch(() => null);
    return (s?.files ?? []).filter((f) => f.status !== "deleted" && !f.binary).map((f) => f.path);
  }

  async function todo(mode: JaBatchMode): Promise<string[]> {
    const failed = st.failed;
    const ok = (p: string) => kindOf(p) !== null && deps.files.has(p) && (failed[p] ?? 0) < FAIL_MAX && !st.skipped[p];
    if (mode === "changed") {
      return (await changedPaths()).filter(ok).filter((p) => ["none", "stale", "error"].includes(deps.ja.status(p))).sort(order);
    }
    if (mode === "stale") {
      // 訳が古いものは、種類を問わない（文書の訳も訳し直す）
      const okStale = (p: string) => deps.files.has(p) && (failed[p] ?? 0) < FAIL_MAX && !st.skipped[p];
      return deps.ja
        .known()
        .filter((k) => k.status === "done" && okStale(k.path) && deps.ja.status(k.path) === "stale")
        .map((k) => k.path)
        .sort(order);
    }
    // missing: 訳を作ったことの無いもの（失敗したものは数に入れる）。今の中身の訳がほかの名前で作ってあれば、訳すときに飛ばす
    const known = new Map(deps.ja.known().map((k) => [k.path, k.status]));
    return deps.files
      .list()
      .filter((p) => {
        const k = known.get(p);
        return (!k || k === "error") && ok(p);
      })
      .sort(order);
  }

  /** 訳さずに飛ばすわけ（読めない・空・長すぎる）。無ければ null */
  function skipReason(path: string): string | null {
    const r = deps.files.read(path);
    if ("error" in r) return r.error;
    if (!r.text.trim()) return "空のファイル";
    const n = r.text.replace(/\n$/, "").split("\n").length;
    if (n > MAX_LINES) return `長すぎる（${n} 行）`;
    return null;
  }

  async function loop(model: string, grain: JaGrain) {
    for (;;) {
      if (st.status === "stopping") {
        Object.assign(st, { status: "stopped", reason: "止めました", current: null });
        break;
      }
      const over = usage.over(BATCH_LIMIT);
      if (over.length) {
        Object.assign(st, {
          status: "paused",
          reason: `${over.map((o) => `${o.label}が ${Math.round(o.utilization * 100)}%`).join("・")}になったので止めました`,
          resetsAt: Math.max(...over.map((o) => o.resetsAt)),
          current: null,
        });
        break;
      }
      const next = (await todo(st.mode))[0];
      if (!next) {
        const reason = st.mode === "changed" ? "変わったファイルは、すべて訳してあります" : st.mode === "stale" ? "訳が古いファイルは、もうありません" : "日本語訳が無いファイルは、もうありません";
        Object.assign(st, { status: "done", reason, current: null });
        break;
      }
      const why = skipReason(next);
      if (why) {
        st.skipped[next] = why;
        save();
        continue;
      }
      // 今の中身の訳がもうある（ほかの名前のファイルで作った）なら、訳さない
      if (deps.ja.status(next) === "done") {
        st.skipped[next] = "同じ中身の訳がある";
        save();
        continue;
      }
      st.current = next;
      save();
      try {
        await deps.ja.run(next, grain, model);
        st.done++;
        delete st.failed[next];
      } catch (e) {
        st.failed[next] = (st.failed[next] ?? 0) + 1;
        st.errors = (st.errors ?? 0) + 1;
        st.lastError = `${next}: ${(e as Error).message}`;
      }
      st.current = null;
      save();
    }
    save();
  }

  return {
    async state(): Promise<JaBatchState> {
      const hasBase = !!(await deps.changes.summary().catch(() => null));
      const modes: JaBatchMode[] = hasBase ? ["changed", "missing", "stale"] : ["missing", "stale"];
      const counts = Object.fromEntries(await Promise.all(modes.map(async (m) => [m, (await todo(m)).length] as const))) as Partial<Record<JaBatchMode, number>>;
      const list = await todo(st.mode);
      return { ...st, modes, counts, remaining: list.length, next: list[0] ?? null, usage: usage.get(), over: usage.over(BATCH_LIMIT), limit: BATCH_LIMIT };
    },
    async start(mode: JaBatchMode, model: string, grain: JaGrain = "fine") {
      if (st.status === "running" || st.status === "stopping") throw new HttpError(409, "まとめて日本語化は動いています");
      if (mode === "changed" && !(await deps.changes.summary().catch(() => null))) throw new HttpError(400, "比べる元が無いので、変更のあるファイルはありません");
      // 押すたびに、この回の数と、読めなかったファイルの記録を消して数え直す。失敗の回数は残す
      // （何度も失敗するファイルで使用量を使わないため）。訳のあるファイルは飛ばすので、残りから続く
      Object.assign(st, { status: "running", mode, current: null, done: 0, errors: 0, skipped: {}, reason: undefined, resetsAt: undefined, lastError: undefined, model, grain });
      save();
      loop(model, grain).catch((e: Error) => {
        Object.assign(st, { status: "stopped", reason: `止まりました: ${e.message}`, current: null });
        save();
      });
    },
    stop() {
      if (st.status === "running") {
        st.status = "stopping";
        save();
      }
    },
    /** 飛ばしたファイル・失敗の数を忘れて、もう一度試せるようにする */
    reset() {
      if (st.status === "running" || st.status === "stopping") throw new HttpError(409, "動いている間は消せません");
      Object.assign(st, { failed: {}, skipped: {}, done: 0, errors: 0, status: "idle", reason: undefined, lastError: undefined });
      save();
    },
  };
}

export type JaBatchService = ReturnType<typeof createJaBatchService>;
