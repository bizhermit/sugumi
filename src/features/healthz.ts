import type { Endpoint } from "../web/routes.ts";

const get: Endpoint = {
  handler: () => {
    return new Response("OK", { headers: { "content-type": "text/plain; charset=utf-8" } });
  },
};

export { get };
