// ファイルのパスの一覧から、フォルダの木を作る。フォルダを先に、名前の順に並べる。
// order（機能の読む順）を渡すと、フォルダは中のファイルが読む順で早いものから並べる（入口から奥の順。テーブルは奥から入口）
export type TreeNode = { name: string; path: string; children?: TreeNode[] };

export function buildTree(paths: string[], order?: string[]): TreeNode[] {
  // フォルダ → 中のファイルの、読む順での一番早い番号
  const rank = new Map<string, number>();
  order?.forEach((p, i) => {
    const parts = p.split("/");
    for (let j = 1; j < parts.length; j++) {
      const d = parts.slice(0, j).join("/");
      if (!rank.has(d)) rank.set(d, i);
    }
  });
  const rankOf = (n: TreeNode) => rank.get(n.path) ?? Number.MAX_SAFE_INTEGER;
  // フォルダは覚えておいて引く（1 つのフォルダにファイルが多くても遅くならないように）
  const dirs = new Map<string, TreeNode>();
  const root: TreeNode = { name: "", path: "", children: [] };
  for (const p of new Set(paths)) {
    const parts = p.split("/");
    let node = root;
    parts.forEach((name, i) => {
      const isFile = i === parts.length - 1;
      const path = parts.slice(0, i + 1).join("/");
      let child = isFile ? undefined : dirs.get(path);
      if (!child) {
        child = isFile ? { name, path } : { name, path, children: [] };
        node.children!.push(child);
        if (!isFile) dirs.set(path, child);
      }
      node = child;
    });
  }
  const sort = (nodes: TreeNode[]) => {
    nodes.sort((a, b) =>
      !!b.children !== !!a.children ? (a.children ? -1 : 1) : (a.children ? rankOf(a) - rankOf(b) : 0) || a.name.localeCompare(b.name),
    );
    for (const n of nodes) if (n.children) sort(n.children);
  };
  sort(root.children!);
  return root.children!;
}
