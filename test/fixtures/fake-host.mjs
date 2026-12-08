#!/usr/bin/env node
// テスト用の偽物の gh・glab。本物の GitHub・GitLab には問い合わせない。
// 環境変数 ICV_FAKE_HOST_DATA の JSON ファイルから、呼ばれ方に合う答えを返す。
//   gh:   pr list --state open|merged → prList[state]、pr view N → prView[N]、api graphql … number=N → graphql[N]
//   glab: mr list（--merged）→ mrList[open|merged]、mr view N → mrView[N]、api …/merge_requests/N/discussions → discussions[N]
// ICV_FAKE_HOST_LOG があれば、受け取った引数を 1 行ずつ書き残す。
import { appendFileSync, readFileSync } from "node:fs";

const args = process.argv.slice(2);
if (process.env.ICV_FAKE_HOST_LOG) appendFileSync(process.env.ICV_FAKE_HOST_LOG, `${JSON.stringify(args)}\n`);
const data = JSON.parse(readFileSync(process.env.ICV_FAKE_HOST_DATA ?? "", "utf8"));
const fail = (msg) => {
  process.stderr.write(`${msg}\n`);
  process.exit(1);
};
const answer = (v) => (v === undefined ? fail(`偽物の答えがありません: ${args.join(" ")}`) : process.stdout.write(JSON.stringify(v)));

const [a, b, c] = args;
if (a === "pr" && b === "list") answer(data.prList?.[args[args.indexOf("--state") + 1]]);
else if (a === "pr" && b === "view") answer(data.prView?.[c]);
else if (a === "mr" && b === "list") answer(data.mrList?.[args.includes("--merged") ? "merged" : "open"]);
else if (a === "mr" && b === "view") answer(data.mrView?.[c]);
else if (a === "api" && b === "graphql") answer(data.graphql?.[args.find((x) => x.startsWith("number="))?.slice(7)]);
else if (a === "api") {
  const n = args.join(" ").match(/merge_requests\/(\d+)\/discussions/)?.[1];
  const pages = data.discussions?.[n];
  if (!pages) fail("偽物の答えがありません");
  // --paginate のように、ページごとの配列を続けて出す
  process.stdout.write(pages.map((p) => JSON.stringify(p)).join(""));
} else fail(`偽物は答えられません: ${args.join(" ")}`);
