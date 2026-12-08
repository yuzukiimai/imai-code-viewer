// import した名前と、その import の先のファイル（組み立て役がつなぐもの・まとめ役を通した使い方で使う）。
// つながり（Graph）は import の先のファイルを知っているが、どの名前を import したかは持っていないので、文字で読み直す

const IMPORT_NAMES_RE = /import\s+(?:type\s+)?([\w$]+\s*,?\s*)?(?:\*\s+as\s+([\w$]+)|\{([^}]*)\})?\s*from\s*["']([^"']+)["']/g;

/** import の書き方（"./services/x.js"）が、import の先（targets。"api/services/x.ts" など）のどれか。相対の書き方だけ */
export function specFile(spec: string, targets: string[]): string | undefined {
  if (!spec.startsWith(".")) return undefined;
  const tail = spec.replace(/^(\.\.?\/)+/, "").replace(/\.[cm]?[jt]sx?$/, "");
  return targets.find((f) => {
    const s = f.replace(/\.[cm]?[jt]sx?$/, "");
    return s.endsWith(`/${tail}`) || s === tail || s.endsWith(`/${tail}/index`);
  });
}

/** ファイルの中で import した名前（別名なら別名）→ import の先のファイル */
export function importedNames(text: string, targets: string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of text.matchAll(IMPORT_NAMES_RE)) {
    const f = specFile(m[4]!, targets);
    if (!f) continue;
    const names = [m[1]?.replace(/[\s,]/g, ""), m[2], ...(m[3] ?? "").split(",").map((x) => x.trim().replace(/^type\s+/, "").split(/\s+as\s+/).at(-1))];
    for (const n of names) if (n) out.set(n, f);
  }
  return out;
}

/**
 * まとめ役（多くの部品を 1 つの型にまとめるファイル。transaction-runner.ts の { orders: IOrderRepository; … } など）を通した使い方。
 * まとめ役の「プロパティ名: 型の名前」の型が import の先のファイルなら、まとめ役を import しているファイルで .プロパティ名.メソッド( と書いている所は、
 * そのファイルを使っているとみる（tx.workerTriggerNotifications.notify(…) → worker-trigger-notification-repository.ts を使う）。
 * 返すもの: 使われるファイル → 使う側
 */
export function hubUsers(hubs: string[], g: { imports: Map<string, Map<string, boolean>>; importers: Map<string, Set<string>> }, read: (p: string) => string | null): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const hub of hubs) {
    const text = read(hub);
    if (!text) continue;
    const fileOf = importedNames(text, [...(g.imports.get(hub)?.keys() ?? [])]);
    const props = new Map<string, string>();
    for (const m of text.matchAll(/\b([a-z][\w$]*)\s*\??\s*:\s*([A-Z][\w$]*)\b/g)) {
      const f = fileOf.get(m[2]!);
      if (f) props.set(m[1]!, f);
    }
    if (!props.size) continue;
    const re = new RegExp(`\\.\\s*(${[...props.keys()].join("|")})\\s*\\.\\s*[\\w$]+\\s*\\(`, "g");
    for (const user of g.importers.get(hub) ?? []) {
      for (const m of (read(user) ?? "").matchAll(re)) {
        const to = props.get(m[1]!)!;
        if (to !== user) (out.get(to) ?? out.set(to, new Set()).get(to)!).add(user);
      }
    }
  }
  return out;
}
