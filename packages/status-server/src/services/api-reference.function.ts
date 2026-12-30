import type { IApiCommandLines } from '../interfaces/i-api-command-lines.js';
import type { IApiField } from '../interfaces/i-api-field.js';
import type { IApiReferenceCall } from '../interfaces/i-api-reference-call.js';
import type { JsonValue } from '../interfaces/i-json-value.js';
import type { IOpenApiDocument, IOpenApiSchema } from '../interfaces/i-open-api-document.js';
import { resolveApiSchema } from './api-document.function.js';

/** What stands in the examples where a key goes. */
export const keyPlaceholder = 'YOUR_KEY';

/** @returns a value as one word of a shell. */
function quoteForShell(text: string): string {
  return `'${text.replaceAll("'", String.raw`'\''`)}'`;
}

/**
 * Lists the calls of the document in its own order.
 *
 * @param document - the document.
 * @returns each call with its method and its path.
 */
export function listReferenceCalls({ paths }: IOpenApiDocument): readonly IApiReferenceCall[] {
  return Object.entries(paths).flatMap(([path, operations]) =>
    Object.entries(operations).map(([method, operation]) => ({
      ...{ method: method.toUpperCase(), path, operation },
    })),
  );
}

/**
 * Writes the command that makes a call.
 *
 * @param call - the call.
 * @param address - where the API answers, without a slash at the end.
 * @param pageId - the id of the page.
 * @param body - what it sends.
 * @returns the command for a Unix shell. Only the key and the ids in capitals are left to fill in.
 */
export function buildApiCommand(
  { method, path, operation }: IApiReferenceCall,
  address: string,
  pageId: string,
  body?: JsonValue,
): string {
  const url = `${address}${fillPath(path, operation, pageId)}`;
  return [
    `curl ${method === 'GET' ? '' : `-X ${method} `}${quoteForShell(url)}`,
    `-H 'Authorization: Bearer ${keyPlaceholder}'`,
    ...(body === undefined
      ? []
      : [
          `-H 'Content-Type: application/json'`,
          `-d ${quoteForShell(JSON.stringify(body, null, 2))}`,
        ]),
  ].join(' \\\n  ');
}

/**
 * Writes the same command on one line for each of the two kinds of shell. It can be pasted as it is, which a line break cannot:
 * the two continue a line in different ways.
 *
 * @param call - the call.
 * @param address - where the API answers, without a slash at the end.
 * @param pageId - the id of the page.
 * @param body - what it sends.
 * @returns the command for a Unix shell, and the one for PowerShell, whose `curl` is another program.
 */
export function buildApiCommandLines(
  { method, path, operation }: IApiReferenceCall,
  address: string,
  pageId: string,
  body?: JsonValue,
): IApiCommandLines {
  const url = `${address}${fillPath(path, operation, pageId)}`;
  const text = body === undefined ? null : JSON.stringify(body);
  return {
    unix: [
      `curl ${method === 'GET' ? '' : `-X ${method} `}${quoteForShell(url)}`,
      `-H 'Authorization: Bearer ${keyPlaceholder}'`,
      ...(text === null ? [] : [`-H 'Content-Type: application/json' -d ${quoteForShell(text)}`]),
    ].join(' '),
    powerShell: [
      `Invoke-RestMethod ${quoteForPowerShell(url)}${method === 'GET' ? '' : ` -Method ${method}`}`,
      `-Headers @{ Authorization = 'Bearer ${keyPlaceholder}' }`,
      ...(text === null
        ? []
        : [`-ContentType 'application/json' -Body ${quoteForPowerShell(text)}`]),
    ].join(' '),
  };
}

/** @returns the path with the page's id and the example of each other id. */
function fillPath(
  path: string,
  { parameters }: IApiReferenceCall['operation'],
  pageId: string,
): string {
  const examples = new Map(parameters.map(({ name, example }) => [name, example]));
  return path.replace(/\{(\w+)\}/g, (_, name: string) =>
    encodeURIComponent(name === 'page_id' ? pageId : String(examples.get(name) ?? '')),
  );
}

/** @returns a text between single quotes, in which PowerShell reads two as one. */
function quoteForPowerShell(text: string): string {
  return `'${text.replaceAll("'", "''")}'`;
}

/** @returns the name of what a list holds. */
function nameEntry(schema: IOpenApiSchema): string {
  return schema.$ref?.split('/').at(-1) ?? [schema.type ?? 'object'].flat().join(' or ');
}

/**
 * Says what kind of value a field holds, in the words of JSON.
 *
 * @param schema - its schema.
 * @returns such as `string or null`, `list of Component` or `string, date-time`.
 */
export function describeApiType(schema: IOpenApiSchema): string {
  const { type = 'object', format, items, maxLength } = schema;
  const kinds = [type]
    .flat()
    .map((kind) =>
      kind === 'array' && items !== undefined ? `list of ${nameEntry(items)}` : kind,
    );
  const most =
    maxLength === undefined ? [] : [`${maxLength.toLocaleString('en-US')} characters at most`];
  return [kinds.join(' or '), ...(format === undefined ? [] : [format]), ...most].join(', ');
}

/** @returns the words a value can be: its own, or those under the keys of an object. */
function listWords({ enum: words, additionalProperties }: IOpenApiSchema): readonly string[] {
  const inside = typeof additionalProperties === 'object' ? additionalProperties.enum : undefined;
  return (words ?? inside ?? []).filter((word) => word !== null);
}

/** What is said of a field beside its kind, by whether it is always there and whether that is the usual case. */
const fieldNotes = {
  body: { always: 'needed', sometimes: '' },
  answer: { always: '', sometimes: 'not always there' },
} as const;

/**
 * Lists the fields of an object, for a person to read.
 *
 * @param schema - the object, a list of such, or a reference to either.
 * @param use - whether a call sends it or answers with it.
 * @returns the fields in their order, each with those inside it.
 */
export function listApiFields(
  schema: IOpenApiSchema,
  use: keyof typeof fieldNotes,
): readonly IApiField[] {
  const { properties = {}, required = [], items } = resolveApiSchema(schema);
  if (items !== undefined) {
    return listApiFields(items, use);
  }
  return Object.entries(properties).map(([name, field]) => ({
    ...{ name, type: describeApiType(field), text: field.description ?? '' },
    note: fieldNotes[use][required.includes(name) ? 'always' : 'sometimes'],
    words: listWords(field),
    fields: listApiFields(field, use),
  }));
}
