// 説明の中の言葉を、前提知識・用語集へのリンクにするテスト（文を分けるところだけ。DOM は使わない）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTermIndex, splitTerms } from "../../src/web/lib/term-links.ts";
import type { PrimerCategory } from "../../src/shared/types.ts";

const primer: PrimerCategory[] = [
  {
    id: "c",
    title: "c",
    lead: "",
    items: [
      { id: "async", term: "非同期・async / await・Promise", en: "asynchronous", one: "待つ", body: "" },
      { id: "api", term: "API・REST API", en: "Application Programming Interface", one: "窓口", body: "" },
      { id: "class", term: "クラスとインスタンス", en: "class / instance", one: "設計図", body: "", keys: ["クラス"] },
    ],
  },
];
const idx = buildTermIndex(primer, [{ id: "g1", term: "棚卸し", aliases: ["stocktake"], desc: "在庫を数える作業", source: "manual" }]);
const show = (parts: ReturnType<typeof splitTerms>) => parts.map((p) => (typeof p === "string" ? p : `[${p.kind}:${p.id}:${p.text}]`)).join("");

test("見出しを・と / で分け、英字は単語の区切りで、長い言葉を先に探す。同じ項目は 1 回だけ", () => {
  assert.equal(show(splitTerms("REST API で Promise を await する。API と asyncio", idx, new Set())), "[primer:api:REST API] で [primer:async:Promise] を await する。API と asyncio");
});

test("keys・用語集の別名・英語の名前。自分自身はリンクにしない", () => {
  assert.equal(show(splitTerms("クラスを stocktake で。instance", idx, new Set(), "class")), "クラスを [glossary:g1:stocktake] で。instance");
  assert.equal(show(splitTerms("クラスとインスタンス", idx, new Set())), "[primer:class:クラスとインスタンス]");
});
