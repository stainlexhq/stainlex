import type { SchemaObject } from 'ajv';

import {
  anything,
  choice,
  either,
  flag,
  group,
  mapOf,
  text,
  textList,
} from '../constants/schema-fragments.constant.js';

const exampleLanguages = [
  'typescript',
  'python',
  'go',
  'java',
  'kotlin',
  'ruby',
  'php',
  'csharp',
  'terraform',
  'cli',
  'sql',
];

/**
 * One README example slot. `default` also needs an `endpoint`, as the config reference says.
 *
 * @param description - what the slot shows.
 * @param extra - keys only this slot takes.
 * @returns the schema node.
 */
const exampleSlot = (description: string, extra: SchemaObject = {}): SchemaObject =>
  group(description, {
    type: choice(['request'], 'The example kind.'),
    endpoint: text('The endpoint the example calls, as "get /accounts".'),
    params: { type: 'object', description: 'Query, body and path parameters of the example.' },
    response_property: text('The response property the example logs.'),
    assign_to: text('The variable the result is assigned to.'),
    ...extra,
  });

const exampleSlots: SchemaObject = {
  default: {
    ...exampleSlot('The base example that every other slot inherits.'),
    required: ['endpoint'],
  },
  headline: exampleSlot('The first and most important example.'),
  errors: exampleSlot('The error-handling example.', {
    example_properties: { type: 'object', description: 'Response properties shown on errors.' },
  }),
  retries: exampleSlot('The retries example.'),
  nested_params: exampleSlot('The nested-object parameters example.'),
  http_agent: exampleSlot('The custom HTTP agent example.'),
  raw_response: exampleSlot('The raw-response example.'),
  timeouts: exampleSlot('The timeouts example.'),
  default_headers: exampleSlot('The default-headers example.'),
  pagination: exampleSlot('The pagination example; it must use a paginated method.'),
  streaming: exampleSlot('The streaming example; it must use a streaming method.'),
  file_uploads: exampleSlot('The file-upload example.', {
    file_param: text('The request parameter that holds the file.'),
    file_path: text('The path of the file the example uploads.'),
  }),
};

const languageOverrides: SchemaObject = Object.fromEntries(
  exampleLanguages.map((language) => [
    language,
    group(`Example slots overriding the defaults for ${language}.`, {
      ...exampleSlots,
      ...(language === 'python'
        ? { raw_streaming_response: exampleSlot('The Python raw streaming response example.') }
        : {}),
    }),
  ]),
);

const exampleType = (form: string, key: string): SchemaObject =>
  group(`The model used to show ${form}.`, {
    type: choice(['model'], 'The kind of reference.'),
    model: text('The dotted path of the model, such as cards.transactions.transaction.'),
    [key]: text(`The ${key} to show.`),
  });

/**
 * `readme`: the code examples rendered into each SDK's README.
 *
 * @remarks
 * Slots and per-language overrides share one shape. Only `default` needs an `endpoint`, as before; other slots are typed but not required.
 */
export const readmeSchema: SchemaObject = group('The README example snippets.', {
  example_requests: group('The example requests.', { ...exampleSlots, ...languageOverrides }),
  example_types: group('The models used to illustrate each kind of type.', {
    object: exampleType('how an object is built and read', 'property'),
    nullable: exampleType('a nullable field', 'property'),
    enum: exampleType('an enum', 'option'),
    union: exampleType('a union', 'property'),
    intersection: exampleType('an intersection', 'property'),
  }),
  include_stainless_attribution: flag('Adds a "powered by Stainless" line to the README.'),
});

/**
 * `settings`: SDK-wide generation settings.
 *
 * @remarks
 * `normalizer` accepts `v1` and `v2` (D34). `disable_tests` is deprecated in favour of `disable_mock_tests` (see `deprecatedKeys`).
 */
export const settingsSchema: SchemaObject = group('SDK-wide generation settings.', {
  license: {
    anyOf: [
      { enum: ['Apache-2.0', 'MIT'] },
      group('A custom licence.', {
        name: text('The SPDX identifier of the licence.'),
        contents: text('The full licence text.'),
        extension: text('The file extension of the generated LICENSE file.'),
      }),
    ],
    description: 'The licence of every SDK: Apache-2.0, MIT or a custom one.',
  },
  per_endpoint_security: flag('Sends only the schemes the operation security allows.'),
  file_header: text('A comment placed at the top of every generated file.'),
  mock_server: choice(['steady'], 'The mock server the generated tests run against.'),
  disable_mock_tests: flag('Reports every test that calls the mock server as skipped.'),
  disable_tests: flag('Deprecated: renamed to disable_mock_tests.'),
  unwrap_response_fields: textList('Envelope fields, such as data, that are unwrapped.'),
  unwrap_multiproperty_response_fields: flag('Unwraps envelopes that have several properties.'),
  positional_params: { const: false, description: 'false makes every parameter a named argument.' },
  require_websocket_dependencies: flag('Lists WebSocket dependencies as required.'),
  suggest_all_potential_models: flag('Raises Model/Recommended for every possible model.'),
  prefer_title_over_refnames: flag('Names union variants by title rather than ref name.'),
  sort_schema_properties: flag(
    'false keeps schema properties in spec order instead of sorting them.',
  ),
  python: group('Python-only settings.', {
    license_classifier: text('The licence classifier written into the PyPI metadata.'),
  }),
  normalizer: choice(['v1', 'v2'], 'Which spec normalizer runs; v1 restores the old one.'),
});

const transformArgs: SchemaObject = group('The arguments of the command.', {
  target: either(['string', 'array'], 'The JSONPath, or the paths and schema matches, to act on.', {
    items: either(['string', 'object'], 'A JSONPath, or a schema template to match.', {
      properties: {
        matches_schema: text('A template schema; every deep-equal schema is matched.'),
        ignore: either(['string', 'array'], 'Paths left out of the match.', {
          items: { type: 'string' },
        }),
      },
    }),
  }),
  value: anything('The value to set, append or deep-merge.'),
  template: flag('update only: enables {{value}} substitution inside strings.'),
  keys: textList('remove only: the keys to delete from the target.'),
  from: text('copy and move: the JSONPath of the source node.'),
  to: either(['string', 'array'], 'copy and move: the destination.', { items: { type: 'string' } }),
});

const transformSchema: SchemaObject = group(
  'One transform applied to the spec before generation.',
  {
    command: text(
      'The transform: update, append, merge, remove, copy or move. Real configs also use ' +
        'extractToRefs (scaleapi/scale-agentex), mergeObject and guessDiscriminantUnions ' +
        "(Stainless's own docs-platform v0 sample), UNCONFIRMED (D38): no reference documents them, " +
        'so any name passes the schema and F5 decides whether it is honoured.',
    ),
    reason: text('Why the transform exists.'),
    args: transformArgs,
  },
);

const codeSampleFlags: SchemaObject = Object.fromEntries(
  ['readme', 'x-codeSamples', 'redocly', 'mintlify', 'bump.sh', 'gitbook', 'stainless'].map(
    (provider) => [provider, flag(`Writes the ${provider} code samples.`)],
  ),
);

/**
 * `openapi`: spec transforms and code-sample output.
 *
 * @remarks
 * `transformations` is the deprecated spelling of `transforms`; both validate, and the validator raises `Config/Deprecated` for the old one.
 */
export const openapiSchema: SchemaObject = group('Spec transforms and code-sample output.', {
  transforms: { type: 'array', items: transformSchema, description: 'Transforms, run in order.' },
  transformations: {
    type: 'array',
    items: transformSchema,
    description: 'Deprecated: the old name of transforms.',
  },
  code_samples: either(
    ['string', 'object'],
    'Writes SDK snippets into the output spec. Needs the openapi target: add `openapi: {}` under `targets`.',
    {
      properties: codeSampleFlags,
    },
  ),
  code_sample_languages: mapOf(
    flag('Whether the language is included.'),
    'Languages in samples. Needs the openapi target: add `openapi: {}` under `targets`.',
  ),
});
