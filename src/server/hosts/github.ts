// GitHub の PR を gh で読む。
import type { ReviewRequest } from "../../shared/types.ts";
import { arr, clip, obj, runJson, SHA_RE, str, type Host, type HostDeps, type HostThread, type RequestDetail } from "./host.ts";

const LIST_FIELDS = "number,title,author,headRefName,baseRefName,updatedAt,mergedAt,url,isDraft,state";
const VIEW_FIELDS = "number,title,author,body,state,headRefName,baseRefName,headRefOid,baseRefOid,url,updatedAt,mergedAt,isDraft";

const stateOf = (v: unknown): ReviewRequest["state"] => {
  const s = str(v).toLowerCase();
  return s === "merged" ? "merged" : s === "closed" ? "closed" : "open";
};

function toRequest(v: unknown): ReviewRequest {
  const o = obj(v);
  return {
    number: Number(o.number),
    title: str(o.title),
    author: str(obj(o.author).login),
    state: stateOf(o.state),
    source: str(o.headRefName),
    target: str(o.baseRefName),
    url: str(o.url),
    updatedAt: str(o.updatedAt),
    ...(str(o.mergedAt) ? { mergedAt: str(o.mergedAt) } : {}),
    draft: !!o.isDraft,
  };
}

// 行への指摘（reviewThreads）と、PR 全体へのコメント（comments）。100 件ずつ、続きがあれば読む（合わせて 1000 件まで）
// subjectType が FILE のものは、ファイル全体への指摘。originalCommit は、指摘を書いたときのコミット（古い指摘の行のコードを読むため）
const COMMENTS_QUERY = `query($owner: String!, $name: String!, $number: Int!, $c: String, $t: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      comments(first: 100, after: $c) { pageInfo { hasNextPage endCursor } nodes { author { login } body createdAt url } }
      reviewThreads(first: 100, after: $t) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id isResolved isOutdated path line originalLine startLine originalStartLine diffSide subjectType
          comments(first: 50) { nodes { author { login } body createdAt url originalCommit { oid } } }
        }
      }
    }
  }
}`;
const MAX_PAGES = 10;

const noteOf = (v: unknown) => {
  const o = obj(v);
  return { author: str(obj(o.author).login), at: str(o.createdAt), body: clip(str(o.body)) };
};

export function createGithubHost({ root, command }: HostDeps): Host {
  return {
    kind: "github",
    mark: "#",
    async list(state) {
      const limit = state === "open" ? "50" : "20";
      const raw = await runJson(command, ["pr", "list", "--state", state, "--limit", limit, "--json", LIST_FIELDS], root);
      return arr(raw).map(toRequest).filter((r) => r.number > 0);
    },
    async view(n) {
      const raw = obj(await runJson(command, ["pr", "view", String(n), "--json", VIEW_FIELDS], root));
      const base = str(raw.baseRefOid);
      const head = str(raw.headRefOid);
      // GitHub の baseRefOid は「比べる先のブランチの今の先頭」。比べる元は、これと head の merge-base にする（呼ぶ側で）
      const detail: RequestDetail = {
        ...toRequest(raw),
        description: clip(str(raw.body)),
        baseSha: SHA_RE.test(base) ? base : null,
        headSha: SHA_RE.test(head) ? head : null,
      };
      return detail;
    },
    headRef: (n) => `refs/pull/${n}/head`,
    localRef: (n) => `refs/icv/pr-${n}`,
    keyOf: (n) => `pr-${n}`,
    async comments(n, detail) {
      // {owner}・{repo} は、gh が今のフォルダのリポジトリに置き換える
      const comments: unknown[] = [];
      const threads: unknown[] = [];
      let c: string | null = null;
      let t: string | null = null;
      let moreC = true;
      let moreT = true;
      for (let page = 0; page < MAX_PAGES && (moreC || moreT); page++) {
        const args = ["api", "graphql", "-F", "owner={owner}", "-F", "name={repo}", "-F", `number=${n}`, "-f", `query=${COMMENTS_QUERY}`];
        if (c) args.push("-f", `c=${c}`);
        if (t) args.push("-f", `t=${t}`);
        const pr = obj(obj(obj(obj(await runJson(command, args, root)).data).repository).pullRequest);
        const pc = obj(pr.comments);
        const pt = obj(pr.reviewThreads);
        // 読み終えた方は、次のページでは数えない（同じものを 2 回入れない）
        if (moreC) comments.push(...arr(pc.nodes));
        if (moreT) threads.push(...arr(pt.nodes));
        moreC = moreC && !!obj(pc.pageInfo).hasNextPage && !!str(obj(pc.pageInfo).endCursor);
        moreT = moreT && !!obj(pt.pageInfo).hasNextPage && !!str(obj(pt.pageInfo).endCursor);
        if (moreC) c = str(obj(pc.pageInfo).endCursor);
        if (moreT) t = str(obj(pt.pageInfo).endCursor);
      }
      const out: HostThread[] = [];
      for (const x of comments) {
        const note = noteOf(x);
        out.push({ id: `c-${str(obj(x).url)}`, resolvable: false, resolved: false, notes: [note], url: str(obj(x).url) || detail.url });
      }
      for (const x of threads) {
        const o = obj(x);
        const nodes = arr(obj(o.comments).nodes);
        if (!nodes.length) continue;
        const base = {
          id: str(o.id),
          resolvable: true,
          resolved: !!o.isResolved,
          notes: nodes.map(noteOf),
          url: str(obj(nodes[0]).url) || detail.url,
          path: str(o.path) || undefined,
        };
        // ファイル全体への指摘は、行が無い（古いのではない）
        if (str(o.subjectType) === "FILE") {
          out.push(base);
          continue;
        }
        const old = str(o.diffSide) === "LEFT";
        const outdated = !!o.isOutdated || o.line == null;
        const line = Number(outdated ? o.originalLine : o.line) || undefined;
        const start = Number(outdated ? o.originalStartLine : o.startLine) || undefined;
        const wrote = str(obj(obj(nodes[0]).originalCommit).oid);
        out.push({
          ...base,
          line,
          ...(start && line && start < line ? { startLine: start } : {}),
          side: old ? "old" : "new",
          // 今の行は最新のコミットでの行。古い指摘は、書いたときのコミットでの行。変わる前の行は、比べる元での行
          lineSha: old ? "base" : outdated ? (SHA_RE.test(wrote) ? wrote : undefined) : detail.headSha ?? undefined,
          outdated: outdated && !old,
        });
      }
      return out;
    },
  };
}
