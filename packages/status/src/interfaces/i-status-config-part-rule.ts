import type { StatusConfigPart } from '../enums/status-config-part.enum.js';

/** Where one part of the status page is in `status.yml`, and what it needs (F50, design appendix §B). */
export interface IStatusConfigPartRule {
  /** The part. */
  part: StatusConfigPart;
  /** The part in the words of a message. */
  label: string;
  /** Mapping keys from the file's root to the part's setting. */
  path: readonly string[];
  /** Whether the smallest file must have it. */
  isRequired: boolean;
  /** The part's secret, from the file's root; `null` when it has none. */
  secretPath: readonly string[] | null;
  /** The part it cannot work without, or `null`. */
  neededPart: StatusConfigPart | null;
}
