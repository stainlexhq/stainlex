/**
 * One spec of a Fern project, with its paths made absolute, whichever file named it.
 */
export interface IFernSpecSource {
  /** The OpenAPI spec, absolute and POSIX, or `null` when it is not a local OpenAPI file. */
  path: string | null;
  /** The override files, absolute and POSIX, in the order Fern applies them. */
  overrides: readonly string[];
  /** The overlay files, absolute and POSIX; Fern applies them after the overrides. */
  overlays: readonly string[];
}
