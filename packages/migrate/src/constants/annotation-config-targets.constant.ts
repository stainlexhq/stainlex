/**
 * The config keys an annotation rule may write (M19 design §4.2, task 1514), as key-ownership
 * patterns: `*` is one name in a user-defined map.
 *
 * @remarks
 * Every pattern is checked against the generated key-ownership table when the engine is built, so
 * the list can only name a documented key, or a name inside a documented map
 * (`client_settings.opts.*`, whose children are documented). A fragment whose key path matches no
 * pattern is a stainlex bug and stops the run, so no rule invents a key (P1, appendix §6.1). The
 * rows are the kinds design §4.2 names: the resource tree and its method settings, pagination
 * schemes, client options and headers, retries, skips and code-sample settings.
 */
export const annotationConfigTargets: readonly string[] = [
  'resources.*.methods.*',
  'resources.*.methods.*.paginated',
  'resources.*.methods.*.streaming',
  'resources.*.methods.*.skip',
  'resources.*.methods.*.deprecated',
  'resources.*.methods.*.description',
  'resources.*.methods.*.default_request_options',
  'resources.*.methods.*.mcp',
  'resources.*.models.*',
  'unspecified_endpoints',
  'pagination',
  'environments.*',
  'client_settings.opts.*',
  'client_settings.default_headers',
  'client_settings.default_retries',
  'client_settings.idempotency',
  'readme.example_requests',
  'readme.example_requests.default',
  'openapi.code_samples',
  'openapi.code_sample_languages',
];

/**
 * The reserved first segments an `operation` rule writes to describe the method its operation
 * becomes, rather than a config key; the engine resolves them once per operation.
 *
 * @remarks
 * A rule converts one extension and sees only its value, so the group-name and method-name
 * extensions cannot each name the whole method key. Each fills its slot, and the engine joins them
 * into `resources.<group>…methods.<name>` with the operation's endpoint. `$` cannot begin a config
 * key the bootstrap writes other than `$shared` and `$client`, so no slot shadows a key.
 *
 * So an operation rule's `IConfigFragment.keyPath` may start with a slot rather than a config key
 * (the 1507 interface documents only config keys; this is the one place that widens it). Slot
 * fragments never reach the config: the engine consumes them, then checks the joined method key.
 */
export const operationSlots = {
  /** The resource the method sits in: one name, or the names from the top resource down. */
  resource: '$resource',
  /** The method's name. */
  methodName: '$method_name',
  /** A setting of the method itself: `['$method', 'paginated']`. */
  method: '$method',
} as const;

/** The resource that holds the methods on the client itself, for an operation with no group (F6). */
export const clientResourceName = '$client';

/** The key whose fragments each propose one list item, deduplicated by shape: the pagination schemes (F13). */
export const paginationKey = 'pagination';

/**
 * The key whose fragments each propose endpoints left out of the SDK (F6): one endpoint or a list,
 * joined into one list in walk order, each endpoint once. A skipped operation the rules give no
 * method name lands here.
 */
export const unspecifiedEndpointsKey = 'unspecified_endpoints';
