import type { I18nAddon } from "../lib/_shared/i18n.ts";
import type { ReadFormOptions } from "./form.ts";
import { Page, type Layout } from "./html-document.tsx";

export type RouteHandler = (req: Request) => Response | Page | Promise<Response | Page>;

export type Middleware = (req: Request, next: () => Promise<Response>) => Response | Promise<Response>;

export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type Method = (typeof METHODS)[number];

export type Endpoint = {
  /**
   * GETはリクエストボディを読まないため指定できない。
   */
  readonly body?: ReadFormOptions;
  readonly middleware?: readonly Middleware[];
  readonly handler: RouteHandler;
};

export type Route = Readonly<Partial<Record<Method, Endpoint>>> & {
  readonly i18n?: readonly I18nAddon[];
};

export type RouteMap = Readonly<Record<string, Route>>;

function mapEndpoints(route: Route, map: (endpoint: Endpoint) => Endpoint): Route {
  const mapped: Partial<Record<Method, Endpoint>> = {};
  for (const method of METHODS) {
    const endpoint = route[method];
    if (endpoint != null) mapped[method] = map(endpoint);
  }
  return { ...route, ...mapped };
}

export function prefix(path: string, routes: RouteMap): RouteMap {
  const result: Record<string, Route> = {};
  for (const [key, route] of Object.entries(routes)) {
    result[key === "/" ? path : path + key] = route;
  }
  return result;
}

/**
 * handlersをroutesのすべてのEndpointに付け、Endpoint自身のmiddlewareより先に実行させる。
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

export function layout(def: Layout, routes: RouteMap): RouteMap {
  const result: Record<string, Route> = {};
  for (const [key, route] of Object.entries(routes)) {
    const wrapped = mapEndpoints(route, (endpoint) => ({
      ...endpoint,
      handler: async (req) => {
        const returned = await endpoint.handler(req);
        return returned instanceof Page ? returned.wrap(def) : returned;
      },
    }));
    result[key] = { ...wrapped, i18n: [...(def.i18n ?? []), ...(route.i18n ?? [])] };
  }
  return result;
}
