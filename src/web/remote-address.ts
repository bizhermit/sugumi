import { slot } from "./slot.ts";

export const remoteAddressSlot = slot<string | undefined>("remoteAddress");

/**
 * 接続元のIPアドレスを返却する。
 * `trustProxy`が`true`の場合は、リバースプロキシが設定したX-Forwarded-Forの右端の値を使用する。
 * nginxは接続元で上書きするため値は1つのみ。AWSのALBは右端に追記する（2026-12時点）。そのため、どちらも右端が本当の接続元を示す。
 * X-Forwarded-Forは利用者も送信可能なため、プロキシを経由せずに到達する構成では`true`にしてはならない。
 *
 * @param forwardedFor X-Forwarded-Forの値。
 *   同名のヘッダーを複数受信した場合は、受信した順に`,`で連結したもの。
 * @param socketAddress 接続元のソケットのアドレス。
 *   次の場合に使用する。
 *   - `trustProxy`が`false`の場合
 *   - X-Forwarded-Forがない場合
 *   - X-Forwarded-Forの右端が空の場合
 * @returns 接続元のIPアドレス。
 *   使用するアドレスがない場合は`undefined`。
 *   IPv4射影アドレス（`::ffff:192.0.2.1`）は、IPv4の表記に変換する。
 */
export function resolveRemoteAddress(
  forwardedFor: string | undefined,
  socketAddress: string | undefined,
  trustProxy: boolean,
): string | undefined {
  if (trustProxy && forwardedFor != null) {
    const last = forwardedFor.slice(forwardedFor.lastIndexOf(",") + 1).trim();
    if (last !== "") {
      return normalize(last);
    }
  }
  return socketAddress == null ? undefined : normalize(socketAddress);
}

function normalize(address: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  return mapped?.[1] ?? address;
}
