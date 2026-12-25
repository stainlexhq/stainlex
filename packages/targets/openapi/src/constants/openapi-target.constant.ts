/** The OpenAPI target's name: the key under `targets` in `stainlex.yml` (F32). */
export const openApiTarget = 'openapi';

/** The input spec's copy when the input is JSON (F32). */
export const jsonSpecFileName = 'openapi.json';

/** The input spec's copy when the input is YAML, or several files (F32). */
export const yamlSpecFileName = 'openapi.yml';

/** The spec after `openapi.transforms`, written when the config sets any (F32). */
export const transformedSpecFileName = 'openapi.with-transforms.yml';

/** The spec with SDK code samples, written when `openapi.code_samples` names a provider (F32). */
export const sampledSpecFileName = 'openapi.with-code-samples.yml';
