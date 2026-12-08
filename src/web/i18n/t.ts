/**
 * Typed message lookup: `t("landing.primaryCta")`, `t("common.reference", { requestId })`.
 * Keys are checked at compile time against `en.ts`.
 */
import { en, type Messages } from "./en.ts";

type Leaves<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends string
    ? `${Prefix}${K}`
    : T[K] extends Record<string, unknown>
      ? Leaves<T[K], `${Prefix}${K}.`>
      : never;
}[keyof T & string];

export type MessageKey = Leaves<Messages>;
export type MessageParams = Record<string, string | number>;

function lookup(key: string): string {
  let node: unknown = en;
  for (const part of key.split(".")) {
    if (node === null || typeof node !== "object" || !Object.hasOwn(node, part)) {
      throw new Error(`Missing message: ${key}`);
    }
    node = (node as Record<string, unknown>)[part];
  }
  if (typeof node !== "string") throw new Error(`Message is not a string: ${key}`);
  return node;
}

/** Replace `{name}` placeholders; unknown placeholders are left visible. */
export function format(template: string, params?: MessageParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : match,
  );
}

export function t(key: MessageKey, params?: MessageParams): string {
  return format(lookup(key), params);
}
