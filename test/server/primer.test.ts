// 前提知識に、このリポジトリの例と profile の primer を足すテスト。
import assert from "node:assert/strict";
import { test } from "node:test";
import { primerFor } from "../../src/server/learn/primer.ts";

test("auto で最初に合ったファイルを例にし、profile の例を先に・分野を足す。無いファイルは出さない", () => {
  const files = ["package.json", "web/package.json", "Dockerfile", "src/a.test.ts", "docs/x.md"];
  const cats = primerFor(
    {
      primer: {
        examples: { docker: [{ label: "本番の箱", path: "deploy/Dockerfile" }, { label: "手元の箱", path: "Dockerfile" }] },
        categories: [
          { id: "biz", title: "9. 業務", lead: "", items: [{ id: "order", term: "注文", en: "", one: "o", body: "b", repo: [{ label: "説明", path: "docs/x.md" }] }] },
          { id: "web", title: "", lead: "", items: [{ id: "extra", term: "足した言葉", en: "", one: "", body: "" }] },
        ],
      },
    },
    files,
  );
  const item = (id: string) => cats.flatMap((c) => c.items).find((x) => x.id === id)!;
  assert.deepEqual(item("json").repo, [{ label: "設定ファイルも JSON", path: "package.json", find: undefined }]);
  assert.deepEqual(item("docker").repo!.map((r) => r.label), ["手元の箱"]);
  assert.deepEqual(item("test").repo!.map((r) => r.path), ["src/a.test.ts"]);
  assert.equal(cats.at(-1)!.id, "biz");
  assert.equal(item("order").repo!.length, 1);
  assert.ok(cats.find((c) => c.id === "web")!.items.some((x) => x.id === "extra"));
});

test("本体と同じ id の項目は、書いた欄だけ置き換え、例は先に足す", () => {
  const files = ["Dockerfile", "docs/d.md"];
  const before = primerFor({}, files).flatMap((c) => c.items).find((x) => x.id === "docker")!;
  const cats = primerFor({ primer: { examples: {}, categories: [{ id: "other", title: "", lead: "", items: [{ id: "docker", term: "", en: "", one: "業務での言い方", body: "", repo: [{ label: "手順", path: "docs/d.md" }] }] }] } }, files);
  const it = cats.flatMap((c) => c.items).find((x) => x.id === "docker")!;
  assert.equal(it.one, "業務での言い方");
  assert.equal(it.term, before.term);
  assert.equal(it.body, before.body);
  assert.deepEqual(it.repo!.map((r) => r.path), ["docs/d.md", "Dockerfile"]);
  // 置き換えだけの分野は、増やさない
  assert.ok(!cats.some((c) => c.id === "other"));
});
