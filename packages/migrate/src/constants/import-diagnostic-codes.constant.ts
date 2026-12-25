/**
 * The `Import/*` codes the shared translators raise (M19 design appendix §6.2), declared once.
 *
 * @remarks
 * The catalogue rows, their severities and their owner live in `@stainlex/diagnostics`; these are
 * the same strings, so a translator never spells a code inline.
 */
export const importDiagnosticCodes = {
  /** Error: more than one API or spec. */
  multipleApis: 'Import/MultipleApis',
  /** Error: a required value the source lacks and the spec cannot supply. */
  missingValue: 'Import/MissingValue',
  /** Warning: a source setting with no stainlex meaning. */
  noEquivalent: 'Import/NoEquivalent',
  /** Note: hosted-only, a vendor pin or docs content, with no effect on the SDK. */
  notImported: 'Import/NotImported',
  /** Error: the spec is hosted or in a registry. */
  specNotLocal: 'Import/SpecNotLocal',
  /** Note: keys filled from the spec bootstrap, listed once. */
  guessed: 'Import/Guessed',
  /** Note: docs content or a vendor setting with no effect on the SDK. */
  notImported: 'Import/NotImported',
  /** Error: the spec is hosted or in a registry, not in the repository. */
  specNotLocal: 'Import/SpecNotLocal',
  /** Error: more than one spec or API, and none picked. */
  multipleApis: 'Import/MultipleApis',
  /** Error: a required value the source lacks. */
  missingValue: 'Import/MissingValue',
  /** Warning: an import-source setting with no stainlex meaning. */
  noEquivalent: 'Import/NoEquivalent',
  /** Fatal: the source's API is not OpenAPI. */
  unsupportedSourceFormat: 'Import/UnsupportedSourceFormat',
  /** Warning: mapped with loss. */
  partialMapping: 'Import/PartialMapping',
  /** Error: an overlay action has no transform equivalent. */
  untranslatableOverlay: 'Import/UntranslatableOverlay',
} as const;
