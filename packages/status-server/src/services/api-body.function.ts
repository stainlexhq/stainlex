import type { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IJsonObject, JsonValue } from '../interfaces/i-json-value.js';
import { createApiRefusal } from './api-refusal.function.js';

/** @returns the refusal of a key whose value is not what it must be. */
function refuseValue(name: string, wanted: string): RequestRefusedException {
  return createApiRefusal(422, `Nothing was saved, because \`${name}\` must be ${wanted}.`);
}

/** Tells a list; `Array.isArray` alone does not narrow a read-only one. */
function isJsonList(value: JsonValue | undefined): value is readonly JsonValue[] {
  return Array.isArray(value);
}

/**
 * Tells whether a JSON value is an object.
 *
 * @param value - the value, if there is one.
 * @returns whether it is an object rather than a list, a single value or nothing.
 */
export function isJsonObject(value: JsonValue | undefined): value is IJsonObject {
  return typeof value === 'object' && value !== null && !isJsonList(value);
}

/**
 * Reads the object that Statuspage's bodies wrap their fields in, such as `component`.
 *
 * @param body - the body.
 * @param name - the key.
 * @returns the object. Keys that nobody reads are left alone, so a script may send back what it was given.
 * @throws {RequestRefusedException} 422 when there is none.
 */
export function readApiObject(body: IJsonObject, name: string): IJsonObject {
  const value = body[name];
  if (!isJsonObject(value)) {
    throw refuseValue(name, 'in the body, as an object');
  }
  return value;
}

/**
 * Reads a text.
 *
 * @param part - the object it is in.
 * @param name - the key.
 * @param maxLength - the most characters it may have.
 * @returns the text without spaces around it; `null` for `null` and for an empty one; `undefined` when it was not sent.
 * @throws {RequestRefusedException} 422 when it is no text, or too long.
 */
export function readApiText(
  part: IJsonObject,
  name: string,
  maxLength = Infinity,
): string | null | undefined {
  const value = part[name];
  if (value === undefined || value === null) {
    return value;
  }
  if (typeof value !== 'string') {
    throw refuseValue(name, 'a text');
  }
  const text = value.trim();
  if (text.length > maxLength) {
    throw refuseValue(name, `${maxLength.toLocaleString('en-US')} characters long at most`);
  }
  return text === '' ? null : text;
}

/**
 * Reads a switch.
 *
 * @param part - the object it is in.
 * @param name - the key.
 * @returns its value; `undefined` when it was not sent. The words `true` and `false` count too, because a form has no other
 *   way to say it.
 * @throws {RequestRefusedException} 422 for anything else.
 */
export function readApiSwitch(part: IJsonObject, name: string): boolean | undefined {
  const value = part[name];
  if (value === undefined || typeof value === 'boolean') {
    return value;
  }
  if (value !== 'true' && value !== 'false') {
    throw refuseValue(name, 'true or false');
  }
  return value === 'true';
}

/**
 * Reads a place in a list.
 *
 * @param part - the object it is in.
 * @param name - the key.
 * @returns the number; `undefined` when it was not sent. A text with it counts too, because a form has no other way to say it.
 * @throws {RequestRefusedException} 422 for anything but a whole number from 0.
 */
export function readApiNumber(part: IJsonObject, name: string): number | undefined {
  const value = part[name];
  if (value === undefined) {
    return undefined;
  }
  if (
    (typeof value !== 'number' && typeof value !== 'string') ||
    !/^\d{1,9}$/.test(String(value))
  ) {
    throw refuseValue(name, 'a whole number, 0 or more');
  }
  return Number(value);
}

/**
 * Reads one word of a fixed list.
 *
 * @param part - the object it is in.
 * @param name - the key.
 * @param choices - the words it may be.
 * @returns the word; `undefined` when it was not sent, or is empty. The reference lists the empty text among the statuses;
 *   that it changes nothing is UNCONFIRMED.
 * @throws {RequestRefusedException} 422 for another word.
 */
export function readApiChoice<TChoice extends string>(
  part: IJsonObject,
  name: string,
  choices: readonly TChoice[],
): TChoice | undefined {
  const text = readApiText(part, name) ?? undefined;
  const choice = choices.find((candidate) => candidate === text);
  if (choice === undefined && text !== undefined) {
    throw refuseValue(name, `one of ${choices.join(', ')}`);
  }
  return choice;
}

/**
 * Reads a list of ids.
 *
 * @param part - the object it is in.
 * @param name - the key.
 * @param wanted - what the list must be, for the refusal.
 * @returns the ids; `undefined` when the list was not sent.
 * @throws {RequestRefusedException} 422 when it is no list of texts.
 */
export function readApiIds(
  part: IJsonObject,
  name: string,
  wanted = 'a list of ids',
): readonly string[] | undefined {
  const value = part[name];
  if (value === undefined) {
    return undefined;
  }
  const entries = isJsonList(value) ? value : [value];
  const ids = entries.filter((entry) => typeof entry === 'string');
  if (!isJsonList(value) || ids.length !== entries.length) {
    throw refuseValue(name, wanted);
  }
  return ids;
}
