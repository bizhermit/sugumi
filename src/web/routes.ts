import type { ReadFormOptions } from "./form.ts";
import { Page, type Layout } from "./page.ts";

export type RouteHandler = (req: Request) => Response | Page | Promise<Response | Page>;

export type Middleware = (req: Request, next: () => Promise<Response>) => Response | Promise<Response>;

export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type Method = (typeof METHODS)[number];

export type Endpoint = {
  /**
   * GETはリクエストボディを読み込まないため指定不可。
   */
  readonly body?: ReadFormOptions;
  readonly middleware?: readonly Middleware[];
  readonly handler: RouteHandler;
};

export type Route = Readonly<Partial<Record<Method, Endpoint>>>;

export type RouteMap = Readonly<Record<string, Route>>;

function mapEndpoints(route: Route, map: (endpoint: Endpoint) => Endpoint): Route {
  const mapped: Partial<Record<Method, Endpoint>> = {};
  for (const method of METHODS) {
    const endpoint = route[method];
    if (endpoint != null) mapped[method] = map(endpoint);
  }
  return mapped;
}

/**
 * `routes`の全てのパスの前に`path`を付与する。`routes`の`"/"`は`path`そのものに変換する。末尾に`"/"`を付与しない。
 */
export function prefix(path: string, routes: RouteMap): RouteMap {
  const result: Record<string, Route> = {};
  for (const [key, route] of Object.entries(routes)) {
    result[key === "/" ? path : path + key] = route;
  }
  return result;
}

/**
 * `handlers`を`routes`の全ての`Endpoint`に設定して、`Endpoint`自身の`middleware`より先に実行させる。
 */
export function middleware(handlers: readonly Middleware[], routes: RouteMap): RouteMap {
  const result: Record<string, Route> = {};
  for (const [key, route] of Object.entries(routes)) {
    result[key] = mapEndpoints(route, (endpoint) => ({
      ...endpoint,
      middleware: [...handlers, ...(endpoint.middleware ?? [])],
    }));
  }
  return result;
}

/**
 * `routes`の全ての`Endpoint`のハンドラーが返却したページに`def`を適用する。ハンドラーが`Response`を返却した場合は何もしない。
 * 入れ子にした場合は外側の`layout()`に指定したレイアウトを外側に適用する。
 */
export function layout(def: Layout, routes: RouteMap): RouteMap {
  const result: Record<string, Route> = {};
  for (const [key, route] of Object.entries(routes)) {
    result[key] = mapEndpoints(route, (endpoint) => ({
      ...endpoint,
      handler: async (req) => {
        const returned = await endpoint.handler(req);
        return returned instanceof Page ? returned.wrap(def) : returned;
      },
    }));
  }
  return result;
}
