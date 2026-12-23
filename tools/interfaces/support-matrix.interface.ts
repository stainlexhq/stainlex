/** One row of a target's refusal registry, as the support matrix reads it (`IRefusalRegistryEntry`). */
export interface ISupportMatrixEntry {
  /** The row's stable id, `<table>.<key>`. */
  id: string;
  /** The row. */
  row: {
    /** The kind of shape. */
    kind: string;
    /** Why it is not written, in the user's words. */
    userPhrase: string;
    /** The feature and milestone or phase that write it. */
    owner: string;
    /** The evidence status: `seen`, `unseen`, `unsurveyed` or `notApplicable`. */
    evidence: string;
  };
}

/** One target with a writer, as the support matrix reads it. */
export interface ISupportMatrixTarget {
  /** The target's name, such as `python`. */
  name: string;
  /** The writer's release state, `shipped` or `preview`. */
  releaseState: string;
  /** The artefact kinds the target's language profile writes. */
  writtenArtefacts: readonly string[];
  /** The target's refusal registry. */
  registry: readonly ISupportMatrixEntry[];
}

/** Everything the support matrix is rendered from. */
export interface ISupportMatrixInput {
  /** The targets with a writer. */
  targets: readonly ISupportMatrixTarget[];
  /** Every artefact kind a target may write. */
  artefactKinds: readonly string[];
  /** The target names the config knows that have no writer. */
  targetsWithoutWriter: readonly string[];
}
