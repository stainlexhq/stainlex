/**
 * A diagnostic SDKJSON carries per language (`diagnostics`, F45). stainlex writes none (U-6).
 */
export interface ISdkJsonDiagnostic {
  /** The diagnostic's level. */
  level: string;
  /** What it says. */
  message: string;
}
