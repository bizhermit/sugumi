import {
  createI18n,
  DEFAULT_LOCALE,
  toLocale,
  type I18n,
  type I18nAddon,
  type I18nKeyOf,
  type Messages,
} from "../../lib/_shared/i18n.ts";
import { I18N_VERSION_META_NAME, i18nUrl } from "../_shared/i18n.ts";

async function fetchMessages(url: string): Promise<Messages> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`言語リソースの取得に失敗しました: ${url} (${res.status})`);
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 値がすべて文字列であることは、scripts/build-assets.tsが検査している。
  return (await res.json()) as Messages;
}

const LOADING = Symbol.for("app.i18n");

type Shared = { [LOADING]?: Map<string, Promise<Messages>> };

function loadMessages(url: string): Promise<Messages> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- globalThisに独自のプロパティを持たせるための型付け。
  const shared = globalThis as Shared;
  shared[LOADING] ??= new Map();
  const loading = shared[LOADING];
  let messages = loading.get(url);
  if (messages == null) {
    messages = fetchMessages(url).catch((err: unknown) => {
      console.warn(err);
      loading.delete(url);
      return {};
    });
    loading.set(url, messages);
  }
  return messages;
}

export async function loadI18n<A extends I18nAddon = never>(...addons: readonly A[]): Promise<I18n<I18nKeyOf<A>>> {
  const locale = toLocale(document.documentElement.lang) ?? DEFAULT_LOCALE;
  const version = document.querySelector<HTMLMetaElement>(`meta[name="${I18N_VERSION_META_NAME}"]`)?.content ?? "";
  const resources = await Promise.all(
    [undefined, ...addons].map((addon) => loadMessages(i18nUrl(locale, addon, version))),
  );
  const messages: Record<string, string> = {};
  for (const resource of resources) {
    Object.assign(messages, resource);
  }
  return createI18n(locale, messages);
}

export function onI18nLoad<A extends I18nAddon = never>(
  addons: readonly A[],
  run: (i18n: I18n<I18nKeyOf<A>>) => void,
): void {
  void loadI18n(...addons).then(run);
}
