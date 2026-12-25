import { type IJsonObject, isJsonArray, isJsonObject, type JsonValue } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';

import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import { operationSlots } from './annotation-config-targets.constant.js';
import {
  reportNoEquivalentAnnotation,
  reportPartialAnnotation,
  toEndpoint,
} from './speakeasy-annotation-report.constant.js';
import { toPaginationScheme } from './speakeasy-pagination-scheme.constant.js';

/** Where a global parameter goes, by its `in`: the client option key that sends it (F10). */
const globalLocations: ReadonlyMap<string, string> = new Map([
  ['header', 'send_in_header'],
  ['query', 'send_as_query_param'],
  ['path', 'send_as_path_param'],
]);

/** The schema types a client option can have (F10). */
const optionTypes: readonly string[] = ['boolean', 'number', 'string', 'integer'];

/** The Speakeasy MCP annotation fields that have no stainlex key, which `x-speakeasy-mcp` may carry. */
const mcpUnmappedFields: readonly string[] = [
  'title',
  'scopes',
  'readOnlyHint',
  'destructiveHint',
  'idempotentHint',
  'openWorldHint',
];

/** The retry fields with no stainlex key: stainlex retries a count, not an elapsed time. */
const retryUnmappedFields: readonly string[] = [
  'maxElapsedTime',
  'exponent',
  'statusCodes',
  'retryConnectionErrors',
];

/** `x-speakeasy-group`: dotted names, the top resource first, fill the resource slot. */
export function convertGroup(
  value: JsonValue,
  pointer: string,
  collector: DiagnosticCollector,
): readonly IConfigFragment[] {
  const names = typeof value === 'string' ? value.split('.').filter((name) => name !== '') : [];
  if (names.length === 0) {
    reportPartialAnnotation(
      collector,
      'x-speakeasy-group',
      pointer,
      'the value is not a group name, so the operation is not grouped',
    );
    return [];
  }
  return [{ keyPath: [operationSlots.resource], value: names }];
}

/** `x-speakeasy-name-override` on an operation: the method's name. */
export function convertNameOverride(
  value: JsonValue,
  pointer: string,
  collector: DiagnosticCollector,
): readonly IConfigFragment[] {
  if (typeof value !== 'string' || value === '') {
    reportPartialAnnotation(
      collector,
      'x-speakeasy-name-override',
      pointer,
      'the value is not one method name, so the method is not renamed',
    );
    return [];
  }
  return [{ keyPath: [operationSlots.methodName], value }];
}

/** `x-speakeasy-deprecation-message` on an operation: the method's `deprecated` message. */
export function convertDeprecationMessage(
  value: JsonValue,
  pointer: string,
  collector: DiagnosticCollector,
): readonly IConfigFragment[] {
  if (typeof value !== 'string') {
    reportPartialAnnotation(
      collector,
      'x-speakeasy-deprecation-message',
      pointer,
      'the value is not a message, so the method is not marked deprecated',
    );
    return [];
  }
  return [{ keyPath: [operationSlots.method, 'deprecated'], value }];
}

/** `x-speakeasy-ignore: true` on an operation: the endpoint is left out of the SDK. */
export function convertIgnore(value: JsonValue, pointer: string): readonly IConfigFragment[] {
  return value === true
    ? [{ keyPath: ['unspecified_endpoints'], value: [toEndpoint(pointer)] }]
    : [];
}

/**
 * `x-speakeasy-usage-example` on an operation: the README's default and headline example.
 * UNCONFIRMED: the value's shape (a flag, or an object with a title); an object's other fields are
 * reported. `headline` is written with `default` because the key reference makes both required.
 */
export function convertUsageExample(
  value: JsonValue,
  pointer: string,
  collector: DiagnosticCollector,
): readonly IConfigFragment[] {
  if (value === false) {
    return [];
  }
  if (isJsonObject(value) && Object.keys(value).length > 0) {
    reportPartialAnnotation(
      collector,
      'x-speakeasy-usage-example',
      pointer,
      `only the flag is carried, not ${Object.keys(value).join(', ')}`,
    );
  }
  const example: IJsonObject = { type: 'request', endpoint: toEndpoint(pointer) };
  return [
    { keyPath: ['readme', 'example_requests'], value: { default: example, headline: example } },
  ];
}

/**
 * `x-speakeasy-server-id` on a server: an environment named by the id. The value read here is
 * `{ id, url }`, which `SpeakeasySpecPrepareService` makes of the id, because a rule sees only its
 * extension's value and the URL is on the server.
 */
export function convertServerId(
  value: JsonValue,
  pointer: string,
  collector: DiagnosticCollector,
): readonly IConfigFragment[] {
  if (!isJsonObject(value) || typeof value.id !== 'string' || typeof value.url !== 'string') {
    reportPartialAnnotation(
      collector,
      'x-speakeasy-server-id',
      pointer,
      'the server has no id and URL, so no environment is written',
    );
    return [];
  }
  return [{ keyPath: ['environments', value.id], value: value.url }];
}

/** `x-speakeasy-mcp` on an operation: the tool's name and description, or no tool. */
export function convertMcp(
  value: JsonValue,
  pointer: string,
  collector: DiagnosticCollector,
): readonly IConfigFragment[] {
  if (!isJsonObject(value)) {
    reportPartialAnnotation(
      collector,
      'x-speakeasy-mcp',
      pointer,
      'the value is not a mapping, so no tool setting is written',
    );
    return [];
  }
  const annotations = isJsonObject(value.annotations) ? value.annotations : {};
  const unmapped = mcpUnmappedFields.filter(
    (field) => Object.hasOwn(value, field) || Object.hasOwn(annotations, field),
  );
  if (unmapped.length > 0) {
    reportNoEquivalentAnnotation(
      collector,
      'x-speakeasy-mcp',
      pointer,
      `${unmapped.join(', ')} have no stainlex key, so the tool keeps stainlex's defaults for them`,
    );
  }
  const tool: IJsonObject = {
    ...(typeof value.name === 'string' ? { tool_name: value.name } : {}),
    ...(typeof value.description === 'string' ? { description: value.description } : {}),
  };
  if (value.disabled === true) {
    return [{ keyPath: [operationSlots.method, 'mcp'], value: false }];
  }
  return Object.keys(tool).length === 0
    ? []
    : [{ keyPath: [operationSlots.method, 'mcp'], value: tool }];
}

/** `x-speakeasy-pagination` on an operation: a pagination scheme and the method's `paginated` name. */
export function convertPagination(
  value: JsonValue,
  pointer: string,
  collector: DiagnosticCollector,
): readonly IConfigFragment[] {
  const mapped = toPaginationScheme(value);
  if (typeof mapped === 'string') {
    reportPartialAnnotation(
      collector,
      'x-speakeasy-pagination',
      pointer,
      `${mapped}, so the method is not marked paginated and the bootstrap guess decides`,
    );
    return [];
  }
  if (mapped.notCarried.length > 0) {
    reportPartialAnnotation(
      collector,
      'x-speakeasy-pagination',
      pointer,
      `${mapped.notCarried.join(' and ')} is not carried`,
    );
  }
  return [
    { keyPath: ['pagination'], value: mapped.scheme },
    { keyPath: [operationSlots.method, 'paginated'], value: mapped.name },
  ];
}

/**
 * `x-speakeasy-retries` on the document: the client's default backoff, milliseconds as seconds.
 * An operation's own retries have no key, since stainlex sets a per-request count and not a backoff.
 */
export function convertDocumentRetries(
  value: JsonValue,
  pointer: string,
  collector: DiagnosticCollector,
): readonly IConfigFragment[] {
  if (!isJsonObject(value)) {
    reportPartialAnnotation(
      collector,
      'x-speakeasy-retries',
      pointer,
      'the value is not a mapping, so no retry setting is written',
    );
    return [];
  }
  const backoff = isJsonObject(value.backoff) ? value.backoff : {};
  const unmapped = retryUnmappedFields.filter(
    (field) => Object.hasOwn(value, field) || Object.hasOwn(backoff, field),
  );
  if (unmapped.length > 0) {
    reportNoEquivalentAnnotation(
      collector,
      'x-speakeasy-retries',
      pointer,
      `${unmapped.join(', ')} have no stainlex key, so the client keeps stainlex's retry count and status codes`,
    );
  }
  const retries: IJsonObject = {
    ...(typeof backoff.initialInterval === 'number'
      ? { initial_delay_seconds: backoff.initialInterval / 1000 }
      : {}),
    ...(typeof backoff.maxInterval === 'number'
      ? { max_delay_seconds: backoff.maxInterval / 1000 }
      : {}),
  };
  return Object.keys(retries).length === 0
    ? []
    : [{ keyPath: ['client_settings', 'default_retries'], value: retries }];
}

/**
 * `x-speakeasy-globals` on the document: one client option per global parameter, that sends the
 * value in its header, query param or path param. A parameter still holding a `$ref` is reported:
 * `SpeakeasySpecPrepareService` inlines the local ones first.
 */
export function convertGlobals(
  value: JsonValue,
  pointer: string,
  collector: DiagnosticCollector,
): readonly IConfigFragment[] {
  const parameters = isJsonObject(value) && isJsonArray(value.parameters) ? value.parameters : [];
  return parameters.flatMap((parameter) => {
    const option = toGlobalOption(parameter);
    if (option === null) {
      reportPartialAnnotation(
        collector,
        'x-speakeasy-globals',
        pointer,
        'a global parameter is not a header, query or path parameter of a primitive type with a name, so it is not a client option',
      );
      return [];
    }
    return [option];
  });
}

/** A global parameter schema's type when a client option can have it, else `null`. */
function toOptionType(schema: JsonValue | undefined): string | null {
  return isJsonObject(schema) &&
    typeof schema.type === 'string' &&
    optionTypes.includes(schema.type)
    ? schema.type
    : null;
}

/** One global parameter as a client option fragment, or `null`. */
function toGlobalOption(parameter: JsonValue): IConfigFragment | null {
  if (!isJsonObject(parameter)) {
    return null;
  }
  const type = toOptionType(parameter.schema);
  const location = typeof parameter.in === 'string' ? globalLocations.get(parameter.in) : undefined;
  if (typeof parameter.name !== 'string' || location === undefined || type === null) {
    return null;
  }
  const optionName = parameter.name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .toLowerCase();
  return {
    keyPath: ['client_settings', 'opts', optionName],
    value: {
      type,
      ...(typeof parameter.description === 'string' ? { description: parameter.description } : {}),
      [location]: parameter.name,
    },
  };
}
