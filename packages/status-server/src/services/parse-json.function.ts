import type { JsonValue } from '../interfaces/i-json-value.js';

/**
 * Reads a text as JSON.
 *
 * @param text - the text.
 * @returns what it says; `undefined` when it is no JSON.
 */
export function parseJson(text: string): JsonValue | undefined {
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return undefined;
  }
}
