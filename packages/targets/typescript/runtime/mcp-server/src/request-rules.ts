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

/** Names in a query or a form by which some servers take another HTTP method than the one that is sent. */
export const methodFieldPattern = /^_(?:http_?)?method$/i;

/** The content type of a form with no files in it. */
const plainFormType = 'application/x-www-form-urlencoded';

/** Whether a server reads a body as a form. Rack, under Rails, also does so for a POST that names no content type. */
export function isForm(httpMethod: string, contentType: string | null): boolean {
  const type = contentType?.toLowerCase() ?? '';
  return type === '' ?
      httpMethod.toUpperCase() === 'POST'
    : type.includes(plainFormType) || type.includes('multipart/form-data');
}

/**
 * Lists the names of the fields in a body that is a form, and none for any other body. The body stays as it is.
 *
 * @returns nothing when the body is a form that cannot be read. Such a request is not to be sent.
 */
export async function readFormNames(
  body: RequestInit['body'],
  httpMethod: string,
  headers: Headers,
): Promise<string[] | undefined> {
  if (body instanceof FormData || body instanceof URLSearchParams) {
    return [...body.keys()];
  }
  const type = headers.get('content-type');
  if (body === undefined || body === null || !isForm(httpMethod, type)) {
    return [];
  }
  const encoding = headers.get('content-encoding') ?? '';
  if (body instanceof ReadableStream || !/^(?:identity)?$/i.test(encoding)) {
    return undefined;
  }
  try {
    const bytes = await new Response(body).arrayBuffer();
    const form = new Response(bytes, { headers: { 'content-type': type || plainFormType } });
    return bytes.byteLength === 0 ? [] : [...(await form.formData()).keys()];
  } catch {
    return undefined;
  }
}

/** The statuses that send a client on to another address. */
export const redirectStatuses: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);
