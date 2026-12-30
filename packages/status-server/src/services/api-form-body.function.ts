import { apiRules } from '../constants/api-rules.constant.js';
import type { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IJsonObject, JsonValue } from '../interfaces/i-json-value.js';
import { createApiRefusal } from './api-refusal.function.js';

/** What stands at one name of a form: a text, a list of texts, or what the names in brackets after it say. */
type FormValue = string | string[] | Map<string, FormValue>;

/** `component[status]`, with `[]` at the end for one entry of a list. */
const fieldNamePattern = /^[\w-]+(?:\[[\w-]+\])*(?:\[\])?$/;

/** Names that mean something to every object of JavaScript. */
const reservedKeys: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

/** @returns the refusal of a form that makes no object. */
function refuseForm(): RequestRefusedException {
  return createApiRefusal(
    400,
    'The names of a form are written like component[status], or component_group[components][] for a list. To send JSON, add the header "Content-Type: application/json".',
  );
}

/** @returns the keys that a name goes through, the outermost first. */
function readKeys(name: string): readonly string[] {
  const keys = name.match(/[\w-]+/g) ?? [];
  const isRefused =
    !fieldNamePattern.test(name) ||
    keys.length > apiRules.maxFormDepth ||
    keys.some((key) => reservedKeys.has(key));
  if (isRefused) {
    throw refuseForm();
  }
  return keys;
}

/** @returns what a key holds, which must be another level; made when it is not there yet. */
function openLevel(level: Map<string, FormValue>, key: string): Map<string, FormValue> {
  const present = level.get(key) ?? new Map<string, FormValue>();
  if (!(present instanceof Map)) {
    throw refuseForm();
  }
  level.set(key, present);
  return present;
}

/** Puts one field in its place. Of a text that is sent twice, the last one counts. */
function applyField(form: Map<string, FormValue>, name: string, text: string): void {
  const keys = readKeys(name);
  const lastKey = keys.at(-1) ?? '';
  const level = keys.slice(0, -1).reduce(openLevel, form);
  const present = level.get(lastKey);
  if (!name.endsWith('[]')) {
    if (present !== undefined && typeof present !== 'string') {
      throw refuseForm();
    }
    level.set(lastKey, text);
    return;
  }
  if (present !== undefined && !Array.isArray(present)) {
    throw refuseForm();
  }
  // Not a copy: with one for each entry, a long list would hold up every other request.
  if (present === undefined) {
    level.set(lastKey, [text]);
  } else {
    present.push(text);
  }
}

function toJsonValue(value: FormValue): JsonValue {
  return value instanceof Map ? toJsonObject(value) : value;
}

function toJsonObject(level: ReadonlyMap<string, FormValue>): IJsonObject {
  return Object.fromEntries([...level].map(([key, value]) => [key, toJsonValue(value)]));
}

/**
 * Reads a form-encoded body into the object that the same call has in JSON: `component[status]=major_outage` gives
 * `{ component: { status: 'major_outage' } }`. The [reference](https://developer.statuspage.io/), under "Sending Data"
 * (retrieved 2026-12-29), shows it with `incident[name]=…` and `incident[components][]=…`.
 *
 * @param text - the body.
 * @returns the object. Every value in it is a text.
 * @throws {RequestRefusedException} 400 for more than 1,000 names, for a name that is not written so, goes too deep or is reserved, and for one that is
 *   both a value and a level.
 */
export function readApiForm(text: string): IJsonObject {
  const form = new Map<string, FormValue>();
  const fields = [...new URLSearchParams(text)];
  if (fields.length > apiRules.maxFormNames) {
    const limit = apiRules.maxFormNames.toLocaleString('en-US');
    throw createApiRefusal(400, `The form has more than ${limit} names. Send less at once.`);
  }
  for (const [name, value] of fields) {
    applyField(form, name, value);
  }
  return toJsonObject(form);
}
