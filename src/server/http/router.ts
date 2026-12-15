// 小さなルーター。"/api/projects/:id/files" のような形で道を決める。
// 最後を "/*" にすると、その先の残り（/ を含む）を params.rest に入れる。
// ライブラリを足さないために、要る分だけを書いている。
import type { IncomingMessage, ServerResponse } from "node:http";

export type Ctx = {
  req: IncomingMessage;
  res: ServerResponse;
  params: Record<string, string>;
  query: URLSearchParams;
};

/** 返した値は JSON で送る。undefined を返したら、ハンドラが自分で応答したものとする */
export type Handler = (ctx: Ctx) => unknown | Promise<unknown>;

type Route = { method: string; re: RegExp; keys: string[]; handler: Handler };

export function createRouter() {
  const routes: Route[] = [];
  const add = (method: string, pattern: string, handler: Handler) => {
    const keys: string[] = [];
    let src = pattern.replace(/:(\w+)/g, (_, k: string) => {
      keys.push(k);
      return "([^/]+)";
    });
    if (src.endsWith("/*")) {
      keys.push("rest");
      src = `${src.slice(0, -1)}(.*)`;
    }
    routes.push({ method, re: new RegExp(`^${src}$`), keys, handler });
  };
  return {
    get: (p: string, h: Handler) => add("GET", p, h),
    post: (p: string, h: Handler) => add("POST", p, h),
    patch: (p: string, h: Handler) => add("PATCH", p, h),
    delete: (p: string, h: Handler) => add("DELETE", p, h),
    /** 合う道を探す。無ければ null */
    match(method: string, path: string): { handler: Handler; params: Record<string, string> } | null {
      for (const r of routes) {
        if (r.method !== method) continue;
        const m = path.match(r.re);
        if (!m) continue;
        const params: Record<string, string> = {};
        r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1]!)));
        return { handler: r.handler, params };
      }
      return null;
    },
  };
}

export type Router = ReturnType<typeof createRouter>;
