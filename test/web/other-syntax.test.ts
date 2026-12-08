// TS 以外のファイルの文法の見分け方（lib/syntax/other-resolve.ts）のテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { otherAt, otherLangOf } from "../../src/web/lib/syntax/other-resolve.ts";

/** 行の中の文字 needle の位置で見分ける */
const at = (path: string, src: string, line: number, needle: string) => {
  const lines = src.split("\n");
  const col = (lines[line - 1] ?? "").indexOf(needle);
  assert.ok(col >= 0, `${needle} が ${line} 行目に無い`);
  return otherAt(path, lines, line, col);
};

test("ファイルの名前から言語を決める", () => {
  assert.equal(otherLangOf("docker/compose.yaml"), "compose");
  assert.equal(otherLangOf("package.json"), "pkg");
  assert.equal(otherLangOf("app/Dockerfile"), "docker");
  assert.equal(otherLangOf("scripts/run.sh"), "sh");
  assert.equal(otherLangOf("src/a.ts"), null);
});

test("シェル: 変数・パイプ・知らないコマンドの行", () => {
  const src = '#!/bin/sh\nNAME="${NAME:-x}"\ngit ls-files | wc -l\nmytool --flag';
  assert.equal(at("a.sh", src, 1, "#!").syntax?.id, "shShebang");
  assert.equal(at("a.sh", src, 2, "${").syntax?.id, "shVarDefault");
  assert.equal(at("a.sh", src, 3, "|").syntax?.id, "shPipe");
  // 辞書に無いコマンドは、その行の読み方（コマンドと引数）を出す
  const r = at("a.sh", src, 4, "flag").syntax;
  assert.equal(r?.title, "mytool（コマンド）");
  assert.equal(r?.ofLine, true);
});

test("Dockerfile: 命令の上と、RUN の中のシェル", () => {
  const src = "FROM node:24 AS build\nRUN pnpm build && echo ok";
  assert.equal(at("Dockerfile", src, 1, "FROM").syntax?.id, "dFrom");
  assert.equal(at("Dockerfile", src, 1, "AS").syntax?.id, "dStage");
  assert.equal(at("Dockerfile", src, 2, "&&").syntax?.id, "shAndOr");
  // 単語に説明が無ければ、その行の命令（RUN）の説明
  const r = at("Dockerfile", src, 2, "pnpm").syntax;
  assert.equal(r?.id, "dRun");
  assert.equal(r?.ofLine, true);
});

test("compose.yaml: キーの場所と、ファイルの中の説明", () => {
  const src = "services:\n  api:\n    # 外から入る番号\n    ports:\n      - 8080:80";
  const k = at("compose.yaml", src, 4, "ports");
  assert.equal(k.syntax?.id, "cPorts");
  assert.deepEqual(k.key?.path, ["services", "api", "ports"]);
  assert.deepEqual(k.key?.comments, ["外から入る番号"]);
  // 値の上なら、その値が入るキー
  const v = at("compose.yaml", src, 5, "8080");
  assert.equal(v.key?.value, true);
  assert.equal(v.key?.keyLine, 4);
  // サービスの名前
  assert.equal(at("compose.yaml", src, 2, "api").syntax?.id, "cServices");
});

test("package.json と tsconfig.json のキー", () => {
  const pkg = '{\n  "scripts": {\n    "dev": "vite"\n  },\n  "dependencies": { "a": "workspace:*" }\n}';
  assert.equal(at("package.json", pkg, 2, '"scripts"').syntax?.id, "pScripts");
  assert.equal(at("package.json", pkg, 3, '"dev"').syntax?.id, "pScriptName");
  assert.equal(at("package.json", pkg, 5, "workspace").syntax?.id, "pWorkspace");
  const ts = '{\n  "compilerOptions": {\n    "strict": true\n  }\n}';
  assert.equal(at("tsconfig.json", ts, 3, '"strict"').syntax?.id, "tStrict");
});

test("HTML: タグは同じ説明の項目にまとめる", () => {
  const src = "<!doctype html>\n<h1 class=\"t\">題</h1>";
  assert.equal(at("index.html", src, 1, "doctype").syntax?.id, "html:doctype");
  // h1 は h1〜h6 で 1 つの項目
  assert.equal(at("index.html", src, 2, "h1").syntax?.id, "html:tag:h6");
  assert.equal(at("index.html", src, 2, "class").syntax?.id, "html:attr:class");
});

test("一般的な YAML のキーは、キーの情報だけ出す", () => {
  const r = at("conf.yaml", "foo:\n  bar: 1", 2, "bar");
  assert.equal(r.syntax, null);
  assert.deepEqual(r.key?.path, ["foo", "bar"]);
});
