// 関係する文書を探す決まりのテスト（ファイルは手で作った一覧から読む）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { relatedDocs } from "../../src/server/files/related-docs.ts";

const files = (m: Record<string, string>) => ({
  list: () => Object.keys(m),
  read: (p: string) => (p in m ? { text: m[p]! } : { error: "ない", status: 404 }),
});

const repo = files({
  "src/server/changes/review-service.ts": "export const x = 1;\n",
  "src/server/changes/README.md": "# 変更のフォルダ\n",
  "src/server/index.ts": "",
  "docs/review.md": "# レビュー\n`src/server/changes/review-service.ts` で読む\n",
  "docs/folder.md": "# フォルダの説明\nsrc/server/changes/ には差分の処理がある\n",
  "docs/name.md": "# 名前だけ\nreview-service.ts を見る\n",
  "docs/tail.md": "# 後ろだけ\n- `changes/review-service.ts`: 読む\n",
  "docs/shallow.md": "# 浅い\nsrc/server/ の下に色々ある\n",
  "docs/index-only.md": "# よくある名前\nindex.ts を見る\n",
  "src/server/changes/notes.md": "# メモ\n[ここ](./review-service.ts)\n",
  "README.md": "# 全体\n",
  "docs/guide.md": "# 案内\n`src/server/index.ts` と `src/server/changes/` と [変更](../src/server/changes/README.md) と `nothing/here.ts`\n",
});

test("パス・リンク・ファイル名・フォルダ・README で関係する文書を探し、点数の順に並べる", () => {
  const r = relatedDocs("src/server/changes/review-service.ts", repo);
  assert.deepEqual(
    r.docs.map((d) => [d.path, d.score]),
    [
      ["docs/review.md", 15],
      ["src/server/changes/notes.md", 10],
      ["docs/tail.md", 8],
      ["docs/folder.md", 5],
      ["docs/guide.md", 5],
      ["docs/name.md", 5],
      ["docs/shallow.md", 4],
      ["src/server/changes/README.md", 3],
    ],
  );
  assert.equal(r.docs[0]!.title, "レビュー");
  assert.deepEqual(r.docs[0]!.reasons, ["このファイルのパスが書いてある", "フォルダ（src/server/changes/）が書いてある"]);
  assert.deepEqual(r.code, [], "コードのファイルでは、出てくるコードは返さない");
});

test("よくある名前（index.ts）は、ファイル名だけでは結び付けない。一番上の README も出さない", () => {
  const r = relatedDocs("src/server/index.ts", repo);
  assert.ok(!r.docs.some((d) => d.path === "docs/index-only.md"));
  assert.ok(!r.docs.some((d) => d.path === "README.md"));
  assert.ok(r.docs.some((d) => d.path === "docs/guide.md"));
});

test("文書を開いているときは、そこに出てくるファイル・フォルダを返す（無いものは出さない）", () => {
  const r = relatedDocs("docs/guide.md", repo);
  assert.deepEqual(r.code, [
    { path: "src/server/index.ts", dir: false },
    { path: "src/server/changes", dir: true },
    { path: "src/server/changes/README.md", dir: false },
  ]);
});
