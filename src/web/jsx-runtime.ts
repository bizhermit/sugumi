import type { Assets } from "./assets.ts";
import type { HtmlElements } from "./_shared/html-attributes.ts";

const NO_ASSETS: readonly Assets[] = [];

class Html {
  readonly value: string;
  readonly assets: readonly Assets[];

  constructor(value: string, assets: readonly Assets[] = NO_ASSETS) {
    this.value = value;
    this.assets = assets;
  }
}
export type { Html };

/**
 * `html`にスタイルとスクリプトを結び付けて返却する。
 * 結び付けたものはこの`html`を含むページの`<head>`で読み込まれる。
 */
export function withAssets(html: Html, assets: Assets): Html {
  return new Html(html.value, [assets, ...html.assets]);
}

function collectAssets(into: Assets[], from: readonly Assets[]): void {
  for (const item of from) {
    if (!into.includes(item)) {
      into.push(item);
    }
  }
}

const INVALID_ATTR_NAME = /[\s"'>/=\p{Cc}]/u;

const VOID_ELEMENTS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr",
]);

type Props = Readonly<Record<string, unknown>>;
type Component = (props: Props) => unknown;

function typeName(value: unknown): string {
  return Object.prototype.toString.call(value);
}

function escapeHtml(value: string): string {
  let html = "";
  let last = 0;
  for (let i = 0; i < value.length; i++) {
    let entity: string;
    switch (value.charCodeAt(i)) {
      case 0x26:
        entity = "&amp;";
        break;
      case 0x3c:
        entity = "&lt;";
        break;
      case 0x3e:
        entity = "&gt;";
        break;
      case 0x22:
        entity = "&quot;";
        break;
      case 0x27:
        entity = "&#39;";
        break;
      default:
        continue;
    }
    html += value.slice(last, i) + entity;
    last = i + 1;
  }
  if (last === 0) return value;
  return html + value.slice(last);
}

function renderChildren(value: unknown, assets: Assets[]): string {
  if (value == null) {
    return "";
  }
  if (value instanceof Html) {
    collectAssets(assets, value.assets);
    return value.value;
  }
  if (Array.isArray(value)) {
    let html = "";
    for (const item of value) {
      html += renderChildren(item, assets);
    }
    return html;
  }
  switch (typeof value) {
    case "string":
      return escapeHtml(value);
    case "number":
    case "bigint":
      return String(value);
    case "boolean":
      return "";
    default:
      throw new TypeError(`JSXに挿入できない値です: ${typeName(value)}`);
  }
}

function joinClassNames(result: string, value: unknown): string {
  if (!value) return result;
  if (Array.isArray(value)) {
    for (const item of value) {
      result = joinClassNames(result, item);
    }
    return result;
  }
  if (typeof value !== "string") {
    throw new TypeError(`属性"className"に使用できない値です: ${typeName(value)}`);
  }
  return result === "" ? value : `${result} ${value}`;
}

function renderClass(className: unknown): string {
  const result = joinClassNames("", className);
  return result === "" ? "" : ` class="${escapeHtml(result)}"`;
}

function renderAttr(name: string, value: unknown): string {
  if (INVALID_ATTR_NAME.test(name)) {
    throw new TypeError(`属性名に使用できません: ${name}`);
  }
  if (value == null) {
    return "";
  }
  if (name === "className") {
    return renderClass(value);
  }
  switch (typeof value) {
    case "string":
    case "number":
    case "bigint":
      return ` ${name}="${escapeHtml(String(value))}"`;
    case "boolean":
      // `aria-*`は値のない形を`true`として処理しないため、`true`・`false`を文字列で出力する。
      if (name.startsWith("aria-")) {
        return ` ${name}="${value}"`;
      }
      return value ? ` ${name}` : "";
    default:
      throw new TypeError(`属性"${name}"に使用できない値です: ${typeName(value)}`);
  }
}

/**
 * `tsc`がJSXをこの関数の呼び出しに変換する。
 * - 子
 *   - 文字列: エスケープする。
 *   - 数値: 文字列にする。
 *   - JSXが生成した値（`Html`）: そのまま出力する。
 *   - `null`・`undefined`・真偽値: 出力しない。
 *   - 配列: 連結する。
 *   - それ以外（オブジェクト等）: `TypeError`をスローする。
 * - 属性
 *   - 文字列: エスケープする。
 *   - 数値: 文字列にする。
 *   - `null`・`undefined`・`false`: 出力しない。
 *   - `true`: 名前のみを出力する。
 *   - `aria-*`の`true`・`false`: 文字列で出力する。
 *   - `className`: 配列を空白で連結して、`class`として出力する。
 *   - それ以外の値（オブジェクト等）: `TypeError`をスローする。
 *   - 属性名に使用不可の文字を含む名前: `TypeError`をスローする。
 */
export function jsx(type: string | Component, props: Props): Html {
  const assets: Assets[] = [];
  // コンポーネントが文字列を返却した場合も、HTMLとしては処理せずにエスケープする。
  if (typeof type === "function") {
    return new Html(renderChildren(type(props), assets), assets);
  }
  let open = `<${type}`;
  for (const [name, value] of Object.entries(props)) {
    if (name !== "children") {
      open += renderAttr(name, value);
    }
  }
  if (VOID_ELEMENTS.has(type)) {
    return new Html(`${open}>`);
  }
  return new Html(`${open}>${renderChildren(props.children, assets)}</${type}>`, assets);
}

/**
 * 子が複数の場合に`tsc`が呼び出す。この実装では区別しない。
 */
export const jsxs = jsx;

/**
 * `tsc`が`<>…</>`をこの関数の呼び出しに変換する。子のみを出力する。
 */
export function Fragment(props: Props): Html {
  const assets: Assets[] = [];
  return new Html(renderChildren(props.children, assets), assets);
}

export declare namespace JSX {
  type Element = Html;
  interface IntrinsicElements extends HtmlElements {
    [tag: string]: Record<string, unknown>;
  }
  interface ElementChildrenAttribute {
    children: unknown;
  }
}
