/**
 * What no request to the API may carry, whichever tool sends it, because the policy judges the method, the path and the
 * host as they are sent. The gate of `execute` and the guard of the tools for each method both keep to it.
 */

/**
 * Headers by which some servers take another method, path, host or sender than the ones that are sent. A name is compared
 * in lower case with each underscore as a hyphen, as many servers read both as the same.
 */
export const overridingHeaderPattern =
  /^(?:host|(?:x-)?forwarded.*|x-real-ip|x-(?:http-)?method(?:-override)?|http-method(?:-override)?|x-original-.*|x-rewrite-.*)$/;

/** Names of a field by which some servers take another HTTP method than the one that is sent, in a query or a body. */
export const methodFieldPattern = /^_(?:http_?)?method$/i;

/** The content type of a form with no files in it. */
const plainFormType = 'application/x-www-form-urlencoded';

/** The content types of JSON with one document on each line. */
const jsonLinesPattern = /ndjson|jsonl/;

/** The content types that Laravel reads fields from as JSON: `application/json`, and any other with such a part. */
const jsonTypePattern = /[/+]json|ndjson/;

/**
 * Whether a server may read fields from a body: from a form, JSON, or a body in several parts. Rack, under Rails, also
 * reads a POST that names no content type as a form.
 */
export function mayHoldFields(httpMethod: string, contentType: string | null): boolean {
  const type = contentType?.toLowerCase() ?? '';
  return type === '' ?
      httpMethod.toUpperCase() === 'POST'
    : type.includes(plainFormType) || type.includes('multipart/') || jsonTypePattern.test(type);
}

/**
 * Lists the names of the fields that a server may read from a body, and none for a body without any. The body stays as
 * it is.
 *
 * @returns nothing when the body may hold fields and cannot be read. Such a request is not to be sent.
 */
export async function readFieldNames(
  body: RequestInit['body'],
  httpMethod: string,
  headers: Headers,
): Promise<string[] | undefined> {
  if (body instanceof FormData || body instanceof URLSearchParams) {
    return [...body.keys()];
  }
  const type = headers.get('content-type') || plainFormType;
  if (body === undefined || body === null || !mayHoldFields(httpMethod, headers.get('content-type'))) {
    return [];
  }
  const encoding = headers.get('content-encoding') ?? '';
  if (body instanceof ReadableStream || !/^(?:identity)?$/i.test(encoding)) {
    return undefined;
  }
  try {
    const bytes = await new Response(body).arrayBuffer();
    if (bytes.byteLength === 0) {
      return [];
    }
    const lowerType = type.toLowerCase();
    if (lowerType.includes(plainFormType) || lowerType.includes('multipart/form-data')) {
      const fields = await new Response(bytes, { headers: { 'content-type': type } }).formData();
      return [...fields.keys()];
    }
    return lowerType.includes('multipart/') ?
        readPartNames(bytes, type)
      : readJsonNames(bytes, jsonLinesPattern.test(lowerType));
  } catch {
    return undefined;
  }
}

/**
 * Lists the names at the top level of JSON. Those deeper inside are data to every server.
 *
 * @param mayBeLines whether the body may be several documents, one on each line. No server reads a field from those, as
 *   they are not one document together. A body of one line is.
 * @throws Error when it is not valid JSON in UTF-8, which another reader could still find a field in.
 */
function readJsonNames(bytes: ArrayBuffer, mayBeLines: boolean): string[] {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (text.trim() === '') {
    return [];
  }
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  if (mayBeLines && lines.length > 1 && !isJson(text)) {
    return [];
  }
  const value: unknown = JSON.parse(text);
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.keys(value) : [];
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Lists the names of the parts of a body that is not a form, such as `multipart/related`. Its parts need no name, and
 * Rack takes the `Content-ID` of one without.
 *
 * @returns nothing when there are no parts, or one has a header that could be read in more than one way.
 */
function readPartNames(bytes: ArrayBuffer, type: string): string[] | undefined {
  const [, quoted, plain] = /;\s*boundary=(?:"([^"\\]+)"|([^\s;"]+))/i.exec(type) ?? [];
  const boundary = quoted ?? plain;
  if (boundary === undefined) {
    return undefined;
  }
  // One character for each byte. A boundary inside a part counts too, which finds more names and never fewer.
  const [, ...parts] = new TextDecoder('latin1').decode(bytes).split(`--${boundary}`);
  const names: string[] = [];
  for (const part of parts) {
    const end = /\r?\n\r?\n/.exec(part)?.index;
    if (end === undefined) {
      if (part.startsWith('--')) {
        continue;
      }
      return undefined;
    }
    // A header may go on in the next line, when that starts with a space.
    const header = part.slice(0, end).replace(/\r?\n[ \t]+/g, ' ');
    for (const [, field = '', value = ''] of header.matchAll(
      /^(content-id|content-disposition)\s*:(.*)$/gim,
    )) {
      const isId = field.toLowerCase() === 'content-id';
      const found = isId ? [value.trim().replace(/^<(.*)>$/, '$1')] : readDispositionNames(value);
      if (found === undefined) {
        return undefined;
      }
      names.push(...found);
    }
  }
  return parts.length === 0 ? undefined : names;
}

/** Reads the name in a `Content-Disposition`, if it has one, and gives nothing when it is written in an unusual way. */
function readDispositionNames(value: string): string[] | undefined {
  const names = [...value.matchAll(/(?<![\w-])name\s*=\s*(?:"([^"\\%]*)"|([^\s;"\\%]+))/gi)];
  const mentions = value.match(/(?<![\w-])name(?=\s*[*=])/gi) ?? [];
  return names.length === mentions.length ?
      names.map(([, quoted, plain]) => quoted ?? plain ?? '')
    : undefined;
}

/** The statuses that send a client on to another address. */
export const redirectStatuses: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);
