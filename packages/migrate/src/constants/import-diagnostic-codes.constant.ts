/**
 * The `Import/*` codes the shared translators raise (M19 design appendix §6.2), declared once.
 *
 * @remarks
 * The catalogue rows, their severities and their owner live in `@stainlex/diagnostics`; these are
 * the same strings, so a translator never spells a code inline.
 */
export const importDiagnosticCodes = {
  /** Note: keys filled from the spec bootstrap, listed once. */
  guessed: 'Import/Guessed',
  /** Warning: mapped with loss. */
  partialMapping: 'Import/PartialMapping',
  /** Error: an overlay action has no transform equivalent. */
  untranslatableOverlay: 'Import/UntranslatableOverlay',
} as const;
