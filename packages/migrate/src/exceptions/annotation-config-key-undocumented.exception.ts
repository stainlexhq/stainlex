/**
 * An annotation rule, or the engine's own target list, names a config key no feature documents.
 *
 * @remarks
 * **An internal fault, so it is deliberately not a `DomainException`**, like
 * `UnknownDiagnosticCodeException`: a rule table is stainlex's code, never the user's input, so the
 * CLI's catch-all maps it to exit `3`. Raised when the engine is built (a target pattern) or when a
 * rule returns a fragment (a key path), so no import ever writes an invented key (P1).
 */
export class AnnotationConfigKeyUndocumentedException extends Error {
  /**
   * @param keyPath - the pattern or key path that is not documented.
   * @param source - what named it: the target list, or the rule's extension and the spec pointer.
   */
  constructor(
    readonly keyPath: string,
    source: string,
  ) {
    super(
      `${source} writes the config key ${keyPath}, which no feature documents for an annotation rule.`,
    );
    this.name = new.target.name;
  }
}
