/**
 * The kind of OpenAPI object a vendor annotation sits on (M19 design §4.2), which tells the spec
 * annotation engine where in its one spec walk to look for an `IAnnotationRule`'s extension.
 *
 * @remarks
 * The kinds the Fern, Speakeasy and `x-readme` annotations of design appendix §6.1 are documented on.
 * The engine (task 1514) adds a kind here when a rule needs one.
 */
export enum AnnotationPlacement {
  /** The document root. */
  document = 'document',
  /** A Server Object. */
  server = 'server',
  /** An Operation Object. */
  operation = 'operation',
  /** A Parameter Object. */
  parameter = 'parameter',
  /** A Schema Object. */
  schema = 'schema',
}
