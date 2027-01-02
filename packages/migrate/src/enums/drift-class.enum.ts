/**
 * The class one changed path of the generator drift D = diff(G0, T1) falls into (repo adoption §4
 * step 3, M7 design §3.3 step 4). Classes are tried in the order listed, and in doubt a path is public.
 */
export enum DriftClass {
  /**
   * Visible to SDK users: it blocks adoption with `Adoption/PublicSurfaceDrift`. An internal path
   * becomes public when a parity check finds a difference that is not accepted (D277, D279).
   */
  publicSurface = 'publicSurface',
  /** Workflows, `scripts/`, `.stats.yml` and the mock-server wiring, by path: accepted, listed for review. */
  scaffolding = 'scaffolding',
  /** Identical once formatted, with comments removed and import runs sorted: accepted. */
  cosmetic = 'cosmetic',
  /** Anything else: accepted only because parity checks 1–3 found no difference. */
  internal = 'internal',
}
