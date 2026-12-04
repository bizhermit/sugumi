import { page } from "../../web/html-document.tsx";
import { i18nSlot } from "../../web/i18n.ts";
import type { Endpoint } from "../../web/routes.ts";

const get: Endpoint = {
  handler: (req) => {
    const { t } = i18nSlot.get(req);

    return page({
      title: (outer) => `${outer} | ${t("user.index.title")}`,
      slots: {
        main: (
          <>
            <h1>{t("user.index.heading")}</h1>
          </>
        ),
      },
    });
  },
};

export { get };
