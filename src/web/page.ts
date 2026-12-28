import type { Html } from "#jsx/jsx-runtime";

export type HtmlTitle = string | ((outer: string | undefined, req: Request) => string);

export type Slots = {
  readonly main: Html;
  readonly [name: string]: Html | undefined;
};

export type Layout = {
  readonly title?: HtmlTitle;
  readonly styles?: string[];
  readonly scripts?: string[];
  readonly render?: (params: { req: Request; slots: Slots }) => Html;
};

export type PageOptions = {
  readonly title?: HtmlTitle;
  readonly styles?: string[];
  readonly scripts?: string[];
  readonly slots: Slots;
  readonly status?: number | undefined;
  readonly headers?: Readonly<Record<string, string>>;
};

export class Page {
  readonly options: PageOptions;
  readonly layouts: readonly Layout[];

  constructor(options: PageOptions, layouts: readonly Layout[] = []) {
    this.options = options;
    this.layouts = layouts;
  }

  wrap(layout: Layout): Page {
    return new Page(this.options, [layout, ...this.layouts]);
  }
}

/**
 * ハンドラーが返却するページを生成する。
 * `createApp()`がHTML全体にする。ルートに指定したレイアウトを外側に適用してから、`<html>`の中に出力する。
 */
export function page(options: PageOptions): Page {
  return new Page(options);
}
