/**
 * The rule ids `init` writes as `# init: <rule id>` above each guessed block (F9 "Explain itself").
 *
 * @remarks
 * The names are stainlex's own (M7 design, decision 9). Each id names the F9 rule that produced the
 * block it sits above; a model's own id is `model-<ModelSelectionSource>`, written by the emitter.
 */
export const initRuleIds = {
  organization: 'organization-name',
  edition: 'edition-newest-verified',
  environments: 'environments-from-servers',
  clientOptions: 'client-options-from-security-schemes',
  securitySchemeOption: 'option-from-security-scheme',
  relativeServerUrl: 'server-url-relative',
  serverVariableOption: 'option-from-server-variable',
  targets: 'targets-shipped-writers',
  pagination: 'pagination-matched-lists',
  resource: 'resource-from-path',
  methods: 'method-names-from-rest-shape',
  clientMethods: 'top-level-methods',
  sharedModels: 'models-used-by-several-resources',
  unmatchedList: 'pagination-unmatched-list',
  defaultOnlyResponse: 'default-only-response',
} as const;

/** The start of a model's rule id, followed by the `ModelSelectionSource` value that declared it. */
export const modelRuleIdPrefix = 'model-';
