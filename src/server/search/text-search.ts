// フォルダ全体の文字の検索。git のフォルダでも普通のフォルダでも同じに動くよう、自前で読む。
import { pathMatcher } from "../../shared/glob.ts";
import { buildMatcher, MatcherError } from "../../shared/search-matcher.ts";
import type { SearchQuery, SearchResult } from "../../shared/types.ts";
import type { FileSource } from "../files/file-source.ts";
import { HttpError } from "../http/respond.ts";

/** 出す行の数の上限（3000） */
const MAX_HITS = 3000;
const MAX_LINE_CHARS = 300;

function matcher(q: SearchQuery): RegExp {
  try {
    return buildMatcher(q);
  } catch (e) {
    if (e instanceof MatcherError) throw new HttpError(400, e.message);
    throw e;
  }
}

export function searchText(files: FileSource, q: SearchQuery): SearchResult {
  const re = matcher(q);
  const hits: SearchResult["hits"] = [];
  const inc = pathMatcher(q.include ?? "");
  const exc = pathMatcher(q.exclude ?? "");
  for (const path of files.list()) {
    if ((inc && !inc(path)) || exc?.(path)) continue;
    const r = files.read(path);
    if (!("text" in r)) continue;
    const lines = r.text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      if (!re.test(line)) continue;
      hits.push({ path, line: i + 1, text: line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS)}…` : line });
      if (hits.length >= MAX_HITS) return { hits, truncated: true };
    }
  }
  return { hits, truncated: false };
}
