/**
 * A behaviour that an edition switches on, named for what it changes.
 *
 * @remarks
 * Every feature reads a switch through `EditionService.isSwitchOn` and never compares edition dates
 * itself (F3, P9), so each behaviour change is declared once, in the edition registry.
 */
export enum EditionSwitch {
  /** Each operation uses its own security requirement (edition `2026-01-30`, owned by F11). */
  perEndpointSecurity = 'perEndpointSecurity',
  /** Union variant names prefer the schema `title` over the reference name (edition `2026-02-23`, F7). */
  unionVariantNameFromTitle = 'unionVariantNameFromTitle',
  /** The V2 normalizer reads the spec (edition `2026-05-06`, F7). */
  normalizerV2 = 'normalizerV2',
  /** The TypeScript target defaults to pnpm instead of yarn (edition `typescript.2025-10-10`, F21). */
  typescriptPnpm = 'typescriptPnpm',
  /** The Go target makes nullable map and array items pointers (edition `go.2026-04-15`, F23). */
  goNullableMapItems = 'goNullableMapItems',
  /** The Go client has a default request timeout (the stainlex-defined edition `go.2027-01-01`, F23). */
  goDefaultRequestTimeout = 'goDefaultRequestTimeout',
  /** The Python target uses uv, not Rye, as its package manager (edition `python.2025-11-20`, F22). */
  pythonUv = 'pythonUv',
}
