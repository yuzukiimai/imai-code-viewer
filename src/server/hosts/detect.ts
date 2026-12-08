// どのホスト（GitHub・GitLab）かを決める。
import type { HostKind } from "../../shared/types.ts";
import type { Config } from "../config.ts";
import { git } from "../git/run.ts";
import { createGithubHost } from "./github.ts";
import { createGitlabHost } from "./gitlab.ts";
import type { Host } from "./host.ts";

/** remote（origin）の URL から、ホストを決める。profile の host があれば、そちらを使う */
export async function detectHost(root: string, config: Config, forced?: HostKind): Promise<Host | { error: string }> {
  let kind = forced ?? null;
  if (!kind) {
    let url = "";
    try {
      url = (await git(root, ["remote", "get-url", "origin"], { timeoutMs: 10_000 })).trim();
    } catch {
      return { error: "remote（origin）がありません。PR・MR は読めません" };
    }
    kind = /github/i.test(url) ? "github" : /gitlab/i.test(url) ? "gitlab" : null;
    if (!kind) return { error: "remote の URL から GitHub か GitLab かが分かりません。profile.json に \"host\": \"github\" か \"gitlab\" を書いてください" };
  }
  return kind === "github" ? createGithubHost({ root, command: config.ghCommand }) : createGitlabHost({ root, command: config.glabCommand });
}
