import { appSlot } from "../../web/context.ts";
import { HttpError } from "../../web/http-error.ts";
import type { Middleware } from "../../web/routes.ts";
import { loginAccountSlot } from "./login-account.ts";
import { loginPathWithReturnTo } from "./_shared/login.ts";
import { findSession, sessionSlot } from "./session.ts";

/**
 * ログインしていないリクエストを拒否する。
 * GET・HEADはログイン後に元のURLへ遷移するようにして、ログイン画面へ遷移させる。それ以外は403で応答する。
 * ログインしている場合は、`sessionSlot`と`loginAccountSlot`を設定してから処理を継続する。
 */
const requireLogin: Middleware = async (req, next) => {
  const { db, session: limits } = appSlot.get(req);
  const session = await findSession(db, limits, req);
  if (session == null) {
    if (req.method === "GET" || req.method === "HEAD") {
      return new Response(null, { status: 303, headers: { Location: loginPathWithReturnTo(new URL(req.url)) } });
    }
    throw new HttpError(403, "ログインしていません。");
  }
  sessionSlot.set(req, session);
  loginAccountSlot.set(req, session.account);
  return await next();
};

export { requireLogin };
