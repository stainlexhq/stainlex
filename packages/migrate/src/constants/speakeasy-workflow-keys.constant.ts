/** A `location` Speakeasy cannot read from here: a registry reference, or a URL (from Speakeasy §2 "Cannot map"). */
export const hostedLocation = /^(?:[a-z][a-z0-9+.-]*:\/\/|registry\.speakeasyapi\.dev\/)/;

/**
 * The registry each `publish` key of a target publishes to, by the language that publishes to it
 * (`targets.python.publish.pypi`, `targets.typescript.publish.npm`; F39).
 */
export const speakeasyPublishRegistries: ReadonlyMap<string, string> = new Map([
  ['python', 'pypi'],
  ['typescript', 'npm'],
]);

/** What each `targets.<name>` key not mapped by a row is, so the finding says why it is not imported. */
export const speakeasyTargetKeyNotes: ReadonlyMap<string, string> = new Map([
  [
    'codeSamples',
    "it publishes code samples to Speakeasy's hosted registry; stainlex writes code samples into the spec through `openapi.code_samples` (F36)",
  ],
  ['testing', 'it is a hosted contract-testing feature; stainlex generates its own tests (F35)'],
]);

/** What each `transformations` entry of a source is, so the finding says why it is not translated. */
export const speakeasyTransformationNotes: ReadonlyMap<string, string> = new Map([
  ['cleanup', 'it only formats the spec, which has no effect on generation'],
  ['removeUnused', 'stainlex has no equivalent that drops unused components'],
  [
    'filterOperations',
    'it keeps or drops operations by operationId, which a transform cannot express without the spec; use `unspecified_endpoints` or a `remove` transform',
  ],
]);
