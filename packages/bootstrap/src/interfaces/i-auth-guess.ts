import type { IClientOptionConfig, IResolvedEditions } from '@stainlex/config';

/**
 * The auth, environments and editions `init` proposes (F9).
 */
export interface IAuthGuess {
  /**
   * The `client_settings.opts` entries, by option name, in the order they print. Listed in the ordinal order of the security
   * scheme names they come from, so the order is the same on every run.
   */
  clientOptions: ReadonlyMap<string, IClientOptionConfig>;
  /** The `environments` map, name to URL, in the spec's `servers` order. The first is the default. */
  environments: ReadonlyMap<string, string>;
  /** The names of the environments whose URL is relative, kept as written; the emitter comments each. */
  relativeEnvironments: ReadonlySet<string>;
  /** The newest top-level edition and the newest edition of each enabled target. */
  editions: IResolvedEditions;
  /** Every enabled target, those without an edition included, in the order they print. */
  targets: readonly string[];
}
