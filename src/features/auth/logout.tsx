import { Form } from "../../components/form/form.tsx";
import { appSlot } from "../../web/context.ts";
import { page } from "../../web/html-document.tsx";
import { i18nSlot } from "../../web/i18n.ts";
import type { Endpoint } from "../../web/routes.ts";
import { clearSessionCookie, deleteSession, sessionSlot } from "./session.ts";

const get: Endpoint = {
  handler: (req) => {
    const { t } = i18nSlot.get(req);
    const pageTitle = t("auth.logout.title");

    return page({
      title: (outer) => `${outer} | ${pageTitle}`,
      slots: {
        main: (
          <main>
            <h1>{pageTitle}</h1>
            <Form req={req} method="post" action="/logout">
              <button type="submit">{t("auth.logout.submit")}</button>
            </Form>
          </main>
        ),
      },
    });
  },
};

const post: Endpoint = {
  handler: async (req) => {
    const { db } = appSlot.get(req);
    const session = sessionSlot.get(req);
    await deleteSession(db, session.token);
    return new Response(null, {
      status: 303,
      headers: { Location: "/login", "set-cookie": clearSessionCookie() },
    });
  },
};

export { get, post };
