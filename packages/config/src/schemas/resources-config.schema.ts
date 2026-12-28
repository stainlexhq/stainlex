import type { SchemaObject } from 'ajv';

import {
  choice,
  durationSchema,
  either,
  flag,
  group,
  headerMap,
  languageNames,
  mapOf,
  nameOrObject,
  real,
  text,
  textList,
  whole,
} from '../constants/schema-fragments.constant.js';
import { outputFormats } from '../constants/target-schema-fragments.constant.js';

const languageItems: SchemaObject = { enum: [...languageNames] };
const languageList: SchemaObject = { type: 'array', items: languageItems };
const skipOrOnly = {
  skip: either(
    ['boolean', 'array'],
    'Skips it everywhere (true) or only for the listed languages.',
    {
      items: languageItems,
    },
  ),
  only: { ...languageList, description: 'Generates it only for these languages.' },
};
/** The keys of a per-language `deprecated` map: a language, or `default` for every other one. */
const deprecationKeys: SchemaObject = { enum: [...languageNames, 'default'] };
const deprecation = (subject: string): SchemaObject =>
  either(['string', 'object'], `The deprecation message for ${subject}; a map is per language.`, {
    additionalProperties: { type: 'string' },
    propertyNames: deprecationKeys,
  });
const mcpExposure = (subject: string, extra: SchemaObject = {}): SchemaObject =>
  either(['boolean', 'object'], `Whether MCP tools are generated for ${subject}.`, {
    properties: { tags: textList('Tags that end users can filter MCP tools by.'), ...extra },
  });
/**
 * The `timeouts` attribute of a Terraform resource: a flag, or a name and default timeout.
 *
 * @remarks
 * Shared with `targets.terraform.options.timeouts`, which overrides only the description, so the shape is written once.
 */
export const terraformTimeoutsSchema: SchemaObject = either(
  ['boolean', 'object'],
  'Adds a timeouts attribute to the Terraform resource.',
  {
    properties: {
      name: text('The name of the timeouts attribute.'),
      default: { ...durationSchema, description: 'The default timeout of the whole operation.' },
    },
  },
);
/**
 * The `data_source` block of a Terraform resource: a flag, or filtering and result-list settings.
 *
 * @remarks
 * Shared with `targets.terraform.options.data_source`, which overrides only the description, so the shape is written once.
 */
export const terraformDataSourceSchema: SchemaObject = either(
  ['boolean', 'object'],
  'Whether data sources are generated, and how.',
  {
    properties: {
      filtering: group('Singular data source filtering.', {
        find_one_by_property_name: text('The name of the filter attribute.'),
      }),
      response_items: group('List data source results.', {
        collection_property_name: text('The name of the results attribute.'),
        default_max_rows: real('The default maximum number of rows fetched.'),
        max_rows_property_name: text('The name of the max-rows attribute.'),
      }),
    },
  },
);
const terraformResource: SchemaObject = either(
  ['boolean', 'object'],
  'Opts the resource into the Terraform provider and configures it.',
  {
    properties: {
      name: text('The Terraform resource name, prefixed with the organization name.'),
      timeouts: terraformTimeoutsSchema,
      resource: flag('Whether the Terraform resource itself is generated.'),
      data_source: terraformDataSourceSchema,
      unsupported_delete_behavior: choice(
        ['warning', 'no_warning'],
        'What delete does when the API has no delete endpoint.',
      ),
      skip_tests_reason: text('Skips the provider tests and records why.'),
      version: whole('The schema version used for state migrations.'),
    },
  },
);

/**
 * Streaming options of one method, which makes it an SSE or JSONL stream.
 *
 * @remarks
 * `param_discriminator` is required, as the config reference marks it (F14, M2b task 71).
 */
const methodStreaming: SchemaObject = group(
  'Makes the method a server-sent-event or JSONL stream.',
  {
    type: choice(['sse', 'jsonl'], 'The streaming protocol; inferred when omitted.'),
    param_discriminator: either(
      ['string', 'null'],
      'The request parameter that switches streaming on.',
    ),
    params_type_name: text('The base name of the streaming and non-streaming param types.'),
    method_name: either(['string', 'object'], 'The name of the separate streaming method.'),
    stream_event_model: text('The $resource.$model that types each event.'),
    synthesize_event_and_data_properties: flag('Exposes the whole SSE event as the event model.'),
    skip: { ...languageList, description: 'Languages that get no streaming for this method.' },
  },
  ['param_discriminator'],
);

const methodTerraform: SchemaObject = group('How the endpoint maps onto a Terraform resource.', {
  method: choice(
    ['create', 'read', 'list', 'upsert', 'update', 'delete', 'skip'],
    'The CRUD role of the endpoint.',
  ),
  id_path_param: text('The path parameter that carries the resource ID.'),
  id_property: text('The property, in path, body or response, that holds the resource ID.'),
  update_behavior: choice(['put', 'json_merge_patch'], 'How update bodies are encoded.'),
  default_timeout: { ...durationSchema, description: 'The timeout of the whole operation.' },
});

const methodCli: SchemaObject = group('How the method appears in the CLI.', {
  enabled: flag('Whether the method becomes a CLI command.'),
  filter: text('A GJSON filter applied to the response by default.'),
  format: choice(outputFormats, 'The default output format; --format overrides it.'),
});

/** An HTTP, webhook-unwrap, WebSocket or alias method: one object holding every variant's keys. */
const methodObject: SchemaObject = group('A method written as an object.', {
  type: choice(['http', 'webhook_unwrap', 'websocket', 'alias'], 'Picks the method variant.'),
  ...skipOrOnly,
  deprecated: deprecation('the method'),
  document: flag('false leaves the method out of snippet documentation.'),
  endpoint: text('The verb and path the method calls, as "get /accounts".'),
  paginated: either(
    ['boolean', 'string'],
    'Marks the method paginated, optionally by scheme name.',
  ),
  unwrap_response: either(
    ['string', 'boolean'],
    'The response property to return instead of the envelope.',
  ),
  positional_params: textList('Parameters generated as positional arguments, in order.'),
  body_param_name: text('The argument that holds a request body that is not an object.'),
  skip_test_reason: either(['string', 'object'], 'Skips the generated test and says why.', {
    additionalProperties: { type: 'string' },
  }),
  default_request_options: group('Per-method request options.', {
    timeout: either(
      ['number', 'string', 'null'],
      'The per-method timeout: milliseconds, or an ISO 8601 duration of days to seconds such as PT60S.',
      { examples: [60000, 'PT60S'] },
    ),
    max_retries: { ...real('The per-method retry count.'), minimum: 0 },
  }),
  docs: group('Snippet documentation of the method.', {
    response_property: either(['string', 'boolean'], 'The response property snippets refer to.'),
  }),
  streaming: methodStreaming,
  terraform: methodTerraform,
  mcp: mcpExposure('the endpoint', {
    tool_name: text('Overrides the MCP tool name.'),
    description: text('Overrides the MCP tool description.'),
  }),
  cli: methodCli,
  event_types: { type: 'object', description: 'Webhook event names mapped to spec operations.' },
  webhook_key_opt: either(
    ['string', 'object', 'null'],
    'The client option that holds the signing key.',
    {
      properties: {
        name: text('The name of the client option.'),
        encoding: choice(['base64', 'utf-8'], 'The encoding of the signing key.'),
      },
    },
  ),
  discriminator: either(['string', 'object'], 'The field that tells webhook payload types apart.'),
  description: text('The docstring for a webhook or WebSocket method.'),
  summary: text('A short summary of a webhook or WebSocket method.'),
  path: text('The WebSocket path.'),
  client_event_schema_uri: text('The union of events the client sends.'),
  server_event_schema_uri: text('The union of events the server sends.'),
  query_params_schema_uri: text('The schema of the connection query parameters.'),
  event_name_separator: text('Splits event names into nested Python helper methods.'),
  to: text('The HTTP method of the same resource that an alias points to.'),
});

const modelObject: SchemaObject = group('A model written as an object.', {
  type: choice(['model', 'alias'], 'Picks the model variant.'),
  openapi_uri: text('The schema the model names: a ref, a bare name or a query.'),
  deduplicate: textList('Schemas that are equal or close to this model and render as it.'),
  force_generation: flag('Generates the model even when no endpoint uses it.'),
  force_params_generation: flag('Generates the param class even when no endpoint uses it.'),
  param_model: text('The $resource.$model that is the param version of this model.'),
  to: text('The target of a model alias, as $resource.$model.'),
  deprecated: deprecation('the model'),
  ...skipOrOnly,
});

/**
 * One `resources.<name>` entry, also the shape of every sub-resource.
 *
 * @remarks
 * Published under `$defs.resource` and referenced by `resources.*` and `subresources.*`, so nesting
 * to any depth is one schema.
 */
export const resourceSchema: SchemaObject = group('A resource: a group of models and methods.', {
  models: mapOf(nameOrObject('A schema ref, or a model object.', modelObject), 'Named types.'),
  methods: mapOf(
    nameOrObject('The shorthand "verb /path", or a method object.', methodObject),
    'The resource methods.',
  ),
  subresources: mapOf({ $ref: '#/$defs/resource' }, 'Nested namespaces under this resource.'),
  description: text('The docstring for the resource.'),
  custom: flag('true swaps the generated resource for hand-written code.'),
  standalone_api: flag('true drops this resource and its parents from generated type names.'),
  use_namespace_in_type_names: flag('Forces (true) or drops (false) resource-name type prefixes.'),
  deprecated: deprecation('the resource'),
  document: flag('false leaves the resource out of snippet documentation.'),
  default_request_options: group('Request options for the whole resource.', {
    headers: headerMap(
      "Headers sent on every request in the resource, by HTTP header name of letters, digits and !#$%&'*+-.^_`|~.",
    ),
  }),
  ...skipOrOnly,
  mcp: mcpExposure('the resource'),
  terraform: terraformResource,
});

/**
 * `resources`: the SDK structure, by resource name, with `$client` and `$shared` reserved.
 *
 * @remarks
 * Entries use a `$ref`, which keeps `resources.*` and `subresources.*` the same node. `$client` and `$shared` are ordinary entries to the schema.
 */
export const resourcesSchema: SchemaObject = mapOf(
  { $ref: '#/$defs/resource', description: 'A resource: a group of models and methods.' },
  'The SDK structure; $shared holds models only and $client holds client methods.',
);
