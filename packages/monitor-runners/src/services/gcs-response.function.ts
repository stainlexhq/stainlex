import type { IGcsListingPage } from '../interfaces/i-gcs-listing-page.js';

/** Parses a response body; the engine's `SyntaxError` quotes the text, so a fixed message replaces it. */
function parseJson(body: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(body));
  } catch {
    throw new Error('Cloud Storage answered a body that is not JSON');
  }
}

/** @returns the `generation` of an object resource; `null` when it has no string one. */
function resolveGeneration(resource: unknown): string | null {
  return typeof resource === 'object' &&
    resource !== null &&
    'generation' in resource &&
    typeof resource.generation === 'string'
    ? resource.generation
    : null;
}

/** @returns the `updated` instant of an object resource; `null` when it has none that is a date. */
function resolveModifiedAt(resource: object): Date | null {
  if (!('updated' in resource) || typeof resource.updated !== 'string') {
    return null;
  }
  const modifiedAt = new Date(resource.updated);
  return Number.isNaN(modifiedAt.getTime()) ? null : modifiedAt;
}

/** @returns the `size` of an object resource in bytes; `null` when it has none that is a number. */
function resolveSize(resource: object): number | null {
  return 'size' in resource && typeof resource.size === 'string' && /^\d+$/.test(resource.size)
    ? Number(resource.size)
    : null;
}

/**
 * Reads the generation from an object's metadata (objects.get).
 *
 * @param body - the response body.
 * @returns the generation, a decimal string.
 * @throws when the body is not JSON or has no string `generation`; a fixed message that never carries the body.
 */
export function readGeneration(body: Uint8Array): string {
  const generation = resolveGeneration(parseJson(body));
  if (generation === null) {
    throw new Error('Cloud Storage answered object metadata without a generation');
  }
  return generation;
}

/**
 * Reads the generation from the answer to an upload (objects.insert). The object is written by then, so an answer
 * that cannot be read is not a failure.
 *
 * @param body - the response body.
 * @returns the generation; `null` when the body does not name it.
 */
export function readWrittenGeneration(body: Uint8Array): string | null {
  try {
    return readGeneration(body);
  } catch {
    return null;
  }
}

/**
 * Reads one page of an object listing (objects.list).
 *
 * @param body - the response body.
 * @returns the page's object names, its objects with their generations, modification times and sizes, and the next page's token.
 * @throws when the body is not JSON; a fixed message that never carries the body.
 */
export function readListingPage(body: Uint8Array): IGcsListingPage {
  const page = parseJson(body);
  if (typeof page !== 'object' || page === null) {
    return { names: [], objects: [], nextPageToken: null };
  }
  const items: unknown[] = 'items' in page && Array.isArray(page.items) ? page.items : [];
  const named = items.flatMap((item) =>
    typeof item === 'object' && item !== null && 'name' in item && typeof item.name === 'string'
      ? [
          {
            name: item.name,
            generation: resolveGeneration(item),
            modifiedAt: resolveModifiedAt(item),
            sizeBytes: resolveSize(item),
          },
        ]
      : [],
  );
  return {
    names: named.map((item) => item.name),
    objects: named.flatMap(({ name, generation, modifiedAt, sizeBytes }) =>
      generation === null || modifiedAt === null || sizeBytes === null
        ? []
        : [{ name, generation, modifiedAt, sizeBytes }],
    ),
    nextPageToken:
      'nextPageToken' in page && typeof page.nextPageToken === 'string' ? page.nextPageToken : null,
  };
}
