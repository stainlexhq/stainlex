/**
 * The URL `stainlex.yml`'s JSON schema is served at, and the schema's `$id`.
 *
 * @remarks
 * The one place it is spelled (D182). It is unversioned: every object in the schema stays open, so the
 * newest schema validates every config ever written. Each release also serves an immutable copy at
 * `https://stainlex.dev/schema/<version>/stainlex.json`.
 */
export const configSchemaUrl = 'https://stainlex.dev/schema/stainlex.json';

/**
 * Line 1 of every `stainlex.yml` stainlex writes: the YAML language server's comment pointing editors
 * at {@link configSchemaUrl} (M19 design §2.4, D182). `init`'s bootstrap writes it, and the Stainless
 * import puts it in place of a Stainless modeline; unversioned, so no upgrade rewrites it.
 */
export const configSchemaModeline = `# yaml-language-server: $schema=${configSchemaUrl}`;
