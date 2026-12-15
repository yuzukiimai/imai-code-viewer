#!/usr/bin/env node
// テスト用の偽物の claude。本物の代わりに、すぐ決まった回答をストリーミングの形で返す。
// 環境変数 ICV_FAKE_LOG があれば、受け取った引数と指示文をそのファイルに書き残す（テストで確かめるため）。
import { appendFileSync } from "node:fs";

const args = process.argv.slice(2);
let prompt = "";
process.stdin.setEncoding("utf8");
for await (const c of process.stdin) prompt += c;
if (process.env.ICV_FAKE_LOG) appendFileSync(process.env.ICV_FAKE_LOG, `${JSON.stringify({ args, prompt, cwd: process.cwd() })}\n`);

const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);

// 使用量（rate_limit_event）。ICV_FAKE_USAGE があれば、その JSON（rate_limit_info）を途中で送る
const usage = () => process.env.ICV_FAKE_USAGE && out({ type: "rate_limit_event", rate_limit_info: JSON.parse(process.env.ICV_FAKE_USAGE) });

// 資料づくり（stream-json で、--include-partial-messages を付けない）: 指示文から、どの資料かを見分けて JSON を返す
if (!args.includes("--include-partial-messages")) {
  // ICV_FAKE_FAIL があれば、失敗を返す
  if (process.env.ICV_FAKE_FAIL) {
    out({ type: "result", is_error: true, result: "偽の失敗" });
    process.exit(1);
  }
  let result;
  const range = prompt.match(/訳す範囲: (\d+)〜(\d+)行目/);
  if (range) {
    const blocks = [];
    for (let i = Number(range[1]); i <= Number(range[2]); i++) blocks.push({ start: i, end: i, ja: `${i}行目の訳` });
    result = JSON.stringify(blocks);
  } else if (prompt.includes("# 変換の決まり")) {
    // コードの変換: 元のコードの型の注釈を雑に消して返す（ルールの md の 1 行目も返し、渡ったことを確かめる）
    const src = prompt.split("<<<コード\n")[1].split("\nコード>>>")[0];
    const rule = prompt.split("# 変換の決まり\n\n")[1].split("\n")[0];
    result = `はい。\n<<<コード\n${src.replace(/: \w+/g, "")}\nコード>>>\n<<<変えたところ\n- 型を消した\n- ${rule}\n変えたところ>>>`;
  } else if (prompt.includes("変更のまとめ")) {
    result = JSON.stringify({
      overview: "a を 2 にし、b を足す変更です。",
      points: ["`src/a.ts:1` の a を 2 にした"],
      readingOrder: [
        { path: "src/b.ts", why: "足した値" },
        { path: "nai.ts", why: "無いファイルは消える" },
        { path: "src/a.ts", why: "変えた値" },
        { path: "src/b.ts", why: "2 回目は消える" },
      ],
      cautions: [],
    });
  } else if (prompt.includes("profile.json の下書き")) {
    result = JSON.stringify({
      description: "テストのプロジェクト",
      layers: [
        { pattern: "^src/routes/", name: "入口", desc: "URL を受ける", color: "entry" },
        { pattern: "^src/(", name: "壊れた", desc: "正規表現が正しくない" },
        { pattern: "^nai/", name: "無い", desc: "合うファイルが無い" },
      ],
      features: [{ kind: "api", label: "api の機能", group: "^src/routes/([^/]+)\\.ts$" }],
      map: { intro: "はじめの文", sections: [{ title: "章は下書きに入れない" }] },
      tours: [{ title: "ツアーは下書きに入れない" }],
      glossary: [],
    });
  } else if (prompt.includes("「全体の地図」")) {
    result = JSON.stringify([
      { id: "0.body", text: "`hello` の話", reason: "goodbye が無くなった" },
      { id: "nai", text: "無い id は消える" },
      { id: "0.one", text: "`hello` を使う" },
    ]);
  } else if (prompt.includes("コードツアー")) {
    result = "```json\n" + JSON.stringify({
      title: "テストのツアー",
      overview: "流れ",
      steps: [
        { path: "src/a.ts", startLine: 2, endLine: 99, title: "hello", explanation: "説明" },
        { path: "nai.ts", startLine: 1, endLine: 1, title: "無いファイル", explanation: "消える" },
      ],
    }) + "\n```";
  } else {
    result = `用語集です。\n${JSON.stringify([{ term: "あいさつ", aliases: ["hello"], desc: "hello 関数のこと" }, { term: "", desc: "空" }])}`;
  }
  out({ type: "system", subtype: "init", session_id: "fake-job" });
  usage();
  out({ type: "result", is_error: false, result });
  process.exit(0);
}
const sid = "fake-session";
const text = "テストの回答です。`src/a.ts:1` を見てください。";
out({ type: "system", subtype: "init", session_id: sid });
usage();
out({ type: "stream_event", event: { type: "message_start" } });
out({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: { file_path: `${process.cwd()}/src/a.ts` } }] } });
out({ type: "stream_event", event: { type: "message_start" } });
for (const ch of [text.slice(0, 5), text.slice(5)]) out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: ch } } });
out({ type: "result", subtype: "success", is_error: false, result: text, session_id: sid });
