/**
 * What the subject of `stainlex explain <subject>` names (M11 design v2 §5.2, D214).
 */
export enum ExplainSubjectKind {
  /** A diagnostic code, which always contains a slash: `Config/UndocumentedKey`. */
  diagnosticCode = 'diagnosticCode',
  /** A config key path, anything else: `targets.typescript.package_name`. */
  configKey = 'configKey',
}
