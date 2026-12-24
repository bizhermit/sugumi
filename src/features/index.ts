import type { Endpoint } from "../web/routes.ts";

const get: Endpoint = {
  handler: () => {
    return new Response(null, { status: 302, headers: { Location: "/login" } });
  },
};

export { get };
