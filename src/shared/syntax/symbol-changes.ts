// ファイルの「何が変わったか」を、関数・クラス・型・定数などの名前の単位で一言にする（AI は使わない）。
// 変わる前と後の宣言（declarations.ts）を比べる。
// 例: 「関数 run を追加」「定数 ERRORS にキー NOT_FOUND を追加」「関数 execute の中身を変更」
import { collectDeclarations, type Decl } from "./declarations.ts";

export type SymbolChange = {
  change: "add" | "mod" | "del";
  text: string;
  /** 変わったあとのファイルでの、その名前の位置（文字の位置）。消したものには無い */
  at?: number;
};

const label = (d: Decl, name: string) => (d.kind === "export default" ? "export default" : `${d.kind} ${name}`);

/** before が null なら、新しく足したファイル */
export function symbolChanges(path: string, before: string | null, after: string): SymbolChange[] {
  const b = before == null ? { decls: new Map<string, Decl>(), imports: new Map<string, string>() } : collectDeclarations(before, path);
  const a = collectDeclarations(after, path);
  const items: SymbolChange[] = [];
  for (const [name, x] of a.decls) {
    const y = b.decls.get(name);
    if (!y) {
      items.push({ change: "add", text: `${label(x, name)} を追加`, at: x.start });
      continue;
    }
    if (x.body === y.body) continue;
    // 中身（メソッド・プロパティ・キー）の単位で分かるときは、そちらで書く
    if (x.members && y.members) {
      const sub: SymbolChange[] = [];
      for (const [m, xm] of x.members) {
        const ym = y.members.get(m);
        if (!ym) sub.push({ change: "add", text: `${label(x, name)} に${xm.kind} ${m} を追加`, at: xm.start });
        else if (ym.text !== xm.text) sub.push({ change: "mod", text: `${label(x, name)} の${xm.kind} ${m} を変更`, at: xm.start });
      }
      for (const [m, ym] of y.members) if (!x.members.has(m)) sub.push({ change: "del", text: `${label(x, name)} から${ym.kind} ${m} を削除`, at: x.start });
      if (sub.length) {
        items.push(...sub);
        continue;
      }
    }
    const text = x.sig != null && y.sig != null ? (x.sig !== y.sig ? `${label(x, name)} の引数・戻り値を変更` : `${label(x, name)} の中身を変更`) : `${label(x, name)} を変更`;
    items.push({ change: "mod", text, at: x.start });
  }
  for (const [name, y] of b.decls) if (!a.decls.has(name)) items.push({ change: "del", text: `${label(y, name)} を削除` });

  // import は、どこから何を読み込むようになったか・やめたか
  const group = (names: string[], imp: Map<string, string>) => {
    const g = new Map<string, string[]>();
    for (const n of names) g.set(imp.get(n)!, [...(g.get(imp.get(n)!) ?? []), n]);
    return g;
  };
  const added = [...a.imports.keys()].filter((n) => !b.imports.has(n));
  const removed = [...b.imports.keys()].filter((n) => !a.imports.has(n));
  for (const [from, ns] of group(added, a.imports)) items.push({ change: "add", text: `import に ${ns.join("・")} を追加（${from} から）` });
  for (const [from, ns] of group(removed, b.imports)) items.push({ change: "del", text: `import から ${ns.join("・")} を削除（${from} から）` });
  return items;
}
