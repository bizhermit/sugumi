import { page } from "../../web/html-document.tsx";
import { i18nSlot } from "../../web/i18n.ts";
import type { Endpoint } from "../../web/routes.ts";
import { loginAccountSlot } from "../auth/login-account.ts";

const get: Endpoint = {
  handler: (req) => {
    const loginAccount = loginAccountSlot.get(req);
    const { t } = i18nSlot.get(req);
    const pageTitle = t("user.home.title");

    return page({
      title: (outer) => `${outer} | ${pageTitle}`,
      slots: {
        main: (
          <>
            <h1>{pageTitle}</h1>
            <p>
              <span>{loginAccount.displayName}</span>
            </p>
          </>
        ),
      },
    });
  },
};

export { get };
