// GitLab の MR を glab で読む。
import type { ReviewRequest } from "../../shared/types.ts";
import { arr, clip, obj, runJson, SHA_RE, str, type Host, type HostDeps, type HostThread } from "./host.ts";

const stateOf = (v: unknown): ReviewRequest["state"] => {
  const s = str(v);
  return s === "merged" ? "merged" : s === "closed" ? "closed" : "open";
};

const authorOf = (v: unknown) => {
  const a = obj(v);
  return str(a.name) || str(a.username);
};

function toRequest(v: unknown): ReviewRequest {
  const o = obj(v);
  return {
    number: Number(o.iid),
    title: str(o.title),
    author: authorOf(o.author),
    state: stateOf(o.state),
    source: str(o.source_branch),
    target: str(o.target_branch),
    url: str(o.web_url),
    updatedAt: str(o.updated_at),
    ...(str(o.merged_at) ? { mergedAt: str(o.merged_at) } : {}),
    draft: !!o.draft || /^Draft:/i.test(str(o.title)),
  };
}

export function createGitlabHost({ root, command }: HostDeps): Host {
  return {
    kind: "gitlab",
    mark: "!",
    async list(state) {
      const args = state === "open" ? ["--per-page", "50"] : ["--merged", "--per-page", "20"];
      const raw = await runJson(command, ["mr", "list", "-F", "json", ...args], root);
      return arr(raw).map(toRequest).filter((r) => r.number > 0);
    },
    async view(n) {
      const raw = obj(await runJson(command, ["mr", "view", String(n), "-F", "json"], root));
      const refs = obj(raw.diff_refs);
      const base = str(refs.base_sha);
      const head = str(refs.head_sha) || str(raw.sha);
      // diff_refs.base_sha は GitLab の「変更」タブの比べる元。merge 済みの MR でも差分が出る
      return {
        ...toRequest(raw),
        description: clip(str(raw.description)),
        baseSha: SHA_RE.test(base) ? base : null,
        headSha: SHA_RE.test(head) ? head : null,
      };
    },
    headRef: (n) => `refs/merge-requests/${n}/head`,
    localRef: (n) => `refs/icv/mr-${n}`,
    keyOf: (n) => `mr-${n}`,
    async comments(n, detail) {
      const raw = await runJson(command, ["api", "--paginate", `projects/:fullpath/merge_requests/${n}/discussions?per_page=100`], root);
      const out: HostThread[] = [];
      for (const d of arr(raw)) {
        const all = arr(obj(d).notes).map(obj);
        // システムの記録（「コミットを足した」など）は除く
        const human = all.filter((x) => !x.system);
        const first = human[0];
        if (!first) continue;
        const resolvables = human.filter((x) => x.resolvable);
        const t: HostThread = {
          id: str(obj(d).id),
          resolvable: resolvables.length > 0,
          resolved: resolvables.length > 0 && resolvables.every((x) => x.resolved),
          notes: human.map((x) => ({ author: authorOf(x.author), at: str(x.created_at), body: clip(str(x.body)) })),
          url: detail.url ? `${detail.url}#note_${str(first.id)}` : "",
        };
        const p = obj(first.position);
        const path = str(p.new_path) || str(p.old_path);
        if (path) {
          t.path = path;
          if (str(p.old_path)) t.oldPath = str(p.old_path);
          const from = obj(obj(p.line_range).start);
          if (p.new_line) {
            t.line = Number(p.new_line);
            t.side = "new";
            if (SHA_RE.test(str(p.head_sha))) t.lineSha = str(p.head_sha);
          } else if (p.old_line) {
            // 消した行（変わる前の行）への指摘
            t.line = Number(p.old_line);
            t.side = "old";
            if (SHA_RE.test(str(p.base_sha))) t.lineSha = str(p.base_sha);
          }
          // 何行かへの指摘。はじめの行が、終わりの行と同じ側の番号を持つときだけ使う
          const start = Number(t.side === "old" ? from.old_line : from.new_line) || 0;
          if (start && t.line && start < t.line) t.startLine = start;
        }
        out.push(t);
      }
      return out;
    },
  };
}
