import { AnnotationPlacement } from '../enums/annotation-placement.enum.js';
import type { IFernAnnotationSource } from '../interfaces/i-fern-annotation-source.js';

/**
 * The documentation page one `x-fern-*` extension is mapped from, retrieved 2026-12-24 (the MCP
 * rows 2026-12-25). Every row of `fernAnnotationSources` cites one.
 */
const extensionsPage = 'https://buildwithfern.com/learn/api-definitions/openapi/extensions';

/**
 * The extension table of the Fern importer (M19 task 1518, from-fern §2): one row per `x-fern-*`
 * extension that maps to a documented stainlex key, or is reported because it cannot.
 *
 * @remarks
 * The value shapes are the ones the cited pages show. Not read, because the engine does not visit
 * where they sit (UNCONFIRMED to ever be reached): `x-fern-bearer`, `x-fern-basic`, `x-fern-header`
 * (security schemes), `x-fern-property-name` and a property's `x-fern-ignore` (inline schemas),
 * `x-fern-server-name`, `x-fern-default-url` and `x-fern-base-url-env` (their exact stainlex key is
 * UNCONFIRMED in from-fern §2). `build` raises `Import/ForeignAnnotationsUnread` for them.
 */
export const fernAnnotationSources: readonly IFernAnnotationSource[] = [
  {
    extensionName: 'x-fern-sdk-group-name',
    placement: AnnotationPlacement.operation,
    configKeys: ['$resource'],
    docsUrl: `${extensionsPage}/method-names`,
  },
  {
    extensionName: 'x-fern-sdk-method-name',
    placement: AnnotationPlacement.operation,
    configKeys: ['$method_name'],
    docsUrl: `${extensionsPage}/method-names`,
  },
  {
    extensionName: 'x-fern-pagination',
    placement: AnnotationPlacement.operation,
    configKeys: ['pagination', '$method.paginated'],
    docsUrl: `${extensionsPage}/pagination`,
  },
  {
    extensionName: 'x-fern-streaming',
    placement: AnnotationPlacement.operation,
    configKeys: ['$method.streaming'],
    docsUrl: 'https://buildwithfern.com/learn/api-definitions/openapi/endpoints/sse',
  },
  {
    extensionName: 'x-fern-ignore',
    placement: AnnotationPlacement.operation,
    configKeys: ['unspecified_endpoints'],
    docsUrl: `${extensionsPage}/ignoring-elements`,
  },
  {
    extensionName: 'x-fern-ignore',
    placement: AnnotationPlacement.schema,
    configKeys: [],
    docsUrl: `${extensionsPage}/ignoring-elements`,
  },
  {
    extensionName: 'x-fern-ignore',
    placement: AnnotationPlacement.parameter,
    configKeys: [],
    docsUrl: `${extensionsPage}/ignoring-elements`,
  },
  {
    extensionName: 'x-fern-type-name',
    placement: AnnotationPlacement.schema,
    configKeys: [],
    docsUrl: `${extensionsPage}/schema-names`,
  },
  {
    extensionName: 'x-fern-parameter-name',
    placement: AnnotationPlacement.parameter,
    configKeys: [],
    docsUrl: `${extensionsPage}/parameter-names`,
  },
  {
    extensionName: 'x-fern-global-headers',
    placement: AnnotationPlacement.document,
    configKeys: ['client_settings.opts.$name'],
    docsUrl: `${extensionsPage}/global-headers`,
  },
  {
    extensionName: 'x-fern-idempotency-headers',
    placement: AnnotationPlacement.document,
    configKeys: ['client_settings.idempotency'],
    docsUrl: `${extensionsPage}/idempotency`,
  },
  {
    extensionName: 'x-fern-retries',
    placement: AnnotationPlacement.operation,
    configKeys: ['$method.default_request_options'],
    docsUrl: `${extensionsPage}/retry-behavior`,
  },
  {
    extensionName: 'x-fern-sdk-variables',
    placement: AnnotationPlacement.document,
    configKeys: ['client_settings.opts.$name'],
    docsUrl: `${extensionsPage}/sdk-variables`,
  },
  {
    extensionName: 'x-fern-availability',
    placement: AnnotationPlacement.operation,
    configKeys: ['$method.deprecated'],
    docsUrl: `${extensionsPage}/availability`,
  },
  {
    extensionName: 'x-fern-deprecation',
    placement: AnnotationPlacement.operation,
    configKeys: [],
    docsUrl: `${extensionsPage}/availability#deprecation-details`,
  },
  {
    extensionName: 'x-fern-examples',
    placement: AnnotationPlacement.operation,
    configKeys: ['readme.example_requests.default'],
    docsUrl: `${extensionsPage}/request-response-examples`,
  },
  {
    extensionName: 'x-fern-audiences',
    placement: AnnotationPlacement.operation,
    configKeys: [],
    docsUrl: `${extensionsPage}/audiences`,
  },
  {
    extensionName: 'x-fern-webhook',
    placement: AnnotationPlacement.operation,
    configKeys: [],
    docsUrl: 'https://buildwithfern.com/learn/api-definitions/openapi/endpoints/webhooks',
  },
  {
    extensionName: 'x-fern-explorer',
    placement: AnnotationPlacement.operation,
    configKeys: [],
    docsUrl: `${extensionsPage}/api-explorer-control`,
  },
  {
    extensionName: 'x-fern-mcp-name',
    placement: AnnotationPlacement.operation,
    configKeys: ['$method.mcp'],
    docsUrl: 'https://buildwithfern.com/learn/mcp-generator/get-started/quickstart',
  },
  {
    extensionName: 'x-fern-mcp-description',
    placement: AnnotationPlacement.operation,
    configKeys: ['$method.mcp'],
    docsUrl: 'https://buildwithfern.com/learn/mcp-generator/get-started/quickstart',
  },
];

/** The `x-fern-availability` values that are not a deprecation: they are badges with no stainlex meaning. */
export const fernBadgeAvailabilities: readonly string[] = [
  'alpha',
  'beta',
  'preview',
  'generally-available',
  'legacy',
];

/** The message of a `deprecated` method whose availability names none (stainlex's own text). */
export const fernDeprecatedFallbackMessage = 'This endpoint is deprecated.';

/**
 * The citation a finding about one extension carries: its name and the Fern page its mapping
 * follows, from the extension table.
 *
 * @param extensionName - an extension of `fernAnnotationSources`.
 * @returns the source sentence of an `Import/*` finding's `detail`.
 */
export const fernSourceOf = (extensionName: string): string =>
  `Fern ${extensionName} (${fernAnnotationSources.find((source) => source.extensionName === extensionName)?.docsUrl ?? extensionsPage}, retrieved 2026-12-24)`;
