import type { JsonValue } from '@stainlex/config';

/**
 * One value an annotation rule sets in the planned config (M19 design §4.2).
 */
export interface IConfigFragment {
  /** The config key the value is set at, one segment per mapping key, such as `['client_settings', 'opts']`. */
  keyPath: readonly string[];
  /** The value set there. */
  value: JsonValue;
}
