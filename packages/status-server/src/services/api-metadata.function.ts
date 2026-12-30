import { apiRules } from '../constants/api-rules.constant.js';
import type { IJsonObject, JsonValue } from '../interfaces/i-json-value.js';
import { isJsonObject } from './api-body.function.js';
import { createApiRefusal } from './api-refusal.function.js';

/** @returns whether a value has no more levels of objects and lists than it may. */
function isWithinDepth(value: JsonValue | undefined, levels: number): boolean {
  if (typeof value !== 'object' || value === null) {
    return true;
  }
  return levels > 0 && Object.values(value).every((part) => isWithinDepth(part, levels - 1));
}

/**
 * Reads `metadata`: an object whose own values are objects too, as the [REST API
 * reference](https://developer.statuspage.io/) has it (version 1.0.0, retrieved 2026-12-29).
 *
 * @param part - the object `incident`.
 * @returns the object as JSON, to keep; `null` for an empty one and for `null`; `undefined` when it was not sent. It takes the
 *   place of all there was: whether Statuspage merges the two is UNCONFIRMED.
 * @throws {RequestRefusedException} 422 for anything else, and for one that is too large. The limits are ours; the
 *   reference names none.
 */
export function readApiMetadata({ metadata }: IJsonObject): string | null | undefined {
  if (metadata === undefined || metadata === null) {
    return metadata;
  }
  if (!isJsonObject(metadata) || !Object.values(metadata).every(isJsonObject)) {
    throw refuseMetadata('an object, and each value in it an object too');
  }
  if (!isWithinDepth(metadata, apiRules.maxMetadataDepth)) {
    throw refuseMetadata(`${String(apiRules.maxMetadataDepth)} levels deep at most`);
  }
  const text = JSON.stringify(metadata);
  if (text.length > apiRules.maxMetadataLength) {
    const limit = apiRules.maxMetadataLength.toLocaleString('en-US');
    throw refuseMetadata(`${limit} characters of JSON at most`);
  }
  return text === '{}' ? null : text;
}

/** @returns the refusal of an object that cannot be kept. */
function refuseMetadata(wanted: string): ReturnType<typeof createApiRefusal> {
  return createApiRefusal(422, `Nothing was saved, because \`metadata\` must be ${wanted}.`);
}
