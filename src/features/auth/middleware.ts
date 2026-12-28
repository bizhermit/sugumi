import { appSlot } from "../../web/context.ts";
import { HttpError } from "../../web/http-error.ts";
import type { Middleware } from "../../web/routes.ts";
import { loginAccountSlot } from "./login-account.ts";
import { loginPathWithReturnTo } from "./_shared/login.ts";
import { findSession, sessionSlot } from "./session.ts";

/**
 * リクエストのセッションを取得して、`sessionSlot`に設定する。
 * セッションがないリクエストでは設定せずに処理を継続する。
 */
const loadSession: Middleware = async (req, next) => {
  const { db, session: limits } = appSlot.get(req);
  const session = await findSession(db, limits, req);
  if (session != null) {
    sessionSlot.set(req, session);
  }
  return await next();
};

/**
 * ログインしていないリクエストを拒否する。`loadSession`の後に実行する。
 * GET・HEADはログイン後に元のURLへ遷移するようにして、ログイン画面へ遷移させる。それ以外は403で応答する。
 * ログインしている場合は、`loginAccountSlot`を設定してから処理を継続する。
 */
const requireLogin: Middleware = async (req, next) => {
  const session = sessionSlot.find(req);
  if (session == null) {
    if (req.method === "GET" || req.method === "HEAD") {
      return new Response(null, { status: 303, headers: { Location: loginPathWithReturnTo(new URL(req.url)) } });
    }
    throw new HttpError(403, "ログインしていません。");
  }
  loginAccountSlot.set(req, session.account);
  return await next();
};

export { loadSession, requireLogin };
