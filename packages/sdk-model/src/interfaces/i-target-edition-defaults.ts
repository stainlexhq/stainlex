/**
 * The target defaults an edition switches on, and the CLI's resolved edition, resolved by the edition
 * service for the target model to apply (F22, F23, F30, F39).
 */
export interface ITargetEditionDefaults {
  /** Whether the Go edition turns `nullable_map_items` on by default (`go.2026-04-15`). */
  isNullableMapItemsDefault: boolean;
  /** Whether the Go edition gives the client a default request timeout (`go.2027-01-01`). */
  isGoRequestTimeoutDefault: boolean;
  /** Whether the Python edition uses uv by default (`python.2025-11-20`, `pythonUv`). */
  isPythonUvDefault: boolean;
  /**
   * The CLI target's resolved edition: `targets.cli.edition`, else the oldest, `cli.2025-10-08`
   * (F3, cli.md); `null` when `targets.cli` is absent.
   */
  cliEdition: string | null;
}
