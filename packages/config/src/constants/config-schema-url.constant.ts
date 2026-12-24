/**
 * The URL `stainlex.yml`'s JSON schema is served at, and the schema's `$id`.
 *
 * @remarks
 * The one place it is spelled (D182). It is unversioned: every object in the schema stays open, so the
 * newest schema validates every config ever written. Each release also serves an immutable copy at
 * `https://stainlex.dev/schema/<version>/stainlex.json`.
 */
export const configSchemaUrl = 'https://stainlex.dev/schema/stainlex.json';
