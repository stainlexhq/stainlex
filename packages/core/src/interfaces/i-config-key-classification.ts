import type { MigrationKeyStatus } from '@stainlex/migrate';

/**
 * What stainlex makes of one config key path: the status `stainlex migrate` gives it, the feature that owns it and
 * that feature's phase, the diagnostic it raises, and the key it is read as or was probably meant to be (M11 task
 * 845). `stainlex explain <key>` prints it, with the schema's description beside it.
 *
 * @remarks
 * Every field is derived from the registries a build judges by, never stated here: the migrate classification
 * (`MigrationClassificationService.classifyKey`), the generated key ownership and its nearest-key suggestion.
 */
export interface IConfigKeyClassification {
  /** The key path, as asked. */
  readonly keyPath: string;
  /** The key's single migration status. */
  readonly status: MigrationKeyStatus;
  /** The feature that owns the key, for example `F21`; `null` for an undocumented key. */
  readonly owner: string | null;
  /** The phase the owning feature ships in, from the key ownership; `null` when no feature owns the key. */
  readonly phase: number | null;
  /** The diagnostic the key raises in a build, or `null` when it raises none. */
  readonly diagnosticCode: string | null;
  /** The key a renamed key is read as, or `null` for any other status. */
  readonly replacement: string | null;
  /** For an undocumented key, the documented sibling it was probably meant to be; otherwise `null`. */
  readonly nearestDocumentedKey: string | null;
}
