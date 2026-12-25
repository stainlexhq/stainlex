/**
 * Where SDKJSON declares one form of a model (F45, M20 task 1570).
 */
export interface IDeclaredModelPath {
  /** The declaration's own path: `<model path> > (schema)`, or `> (params)` for the request form. */
  path: string;
  /** The model's `ISdkJsonModel.stainlessPath`. */
  modelPath: string;
}
