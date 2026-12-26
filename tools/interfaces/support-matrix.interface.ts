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
    /** Whether the target leaves it out with a Warning, and is still written. */
    isLeftOutWithWarning?: boolean;
  };
}

/** The refusals the support matrix shows under one heading. */
export interface ISupportMatrixGroup {
  /** The heading. */
  title: string;
  /** Its rows, in id order. */
  rows: readonly ISupportMatrixEntry[];
}

/** Something a target writes in a form no Stainless SDK shows (`IUnconfirmedForm`). */
export interface ISupportMatrixForm {
  /** Its id. */
  id: string;
  /** What is written, in the user's words. */
  description: string;
}

/** One target with a writer, as the support matrix reads it. */
export interface ISupportMatrixTarget {
  /** The target's name, such as `python`. */
  name: string;
  /** The writer's release state, `shipped` or `preview`. */
  releaseState: string;
  /**
   * The artefact kinds the target's language profile writes, or `null` for a target with no
   * language profile (M20's docs and OpenAPI targets), for which the SDK artefacts do not apply.
   */
  writtenArtefacts: readonly string[] | null;
  /** The target's refusal registry. */
  registry: readonly ISupportMatrixEntry[];
  /** What it writes in an unconfirmed form; absent for none. */
  unconfirmedForms?: readonly ISupportMatrixForm[];
}

/** What a language profile declares about its artefacts, as the support matrix reads it. */
export interface ISupportMatrixArtefactSupport {
  /** The artefact kinds the profile writes. */
  writtenArtefacts: readonly string[];
}

/** A target's language profile, as the support matrix reads it (`ILanguageProfile`). */
export interface ISupportMatrixLanguageProfile {
  /** What the profile declares about its artefacts. */
  artefactSupport: ISupportMatrixArtefactSupport;
}

/** A registered target writer, as the support matrix reads it (`ITargetWriter`). */
export interface ISupportMatrixWriter {
  /** The target name. */
  target: string;
  /** The release state, `shipped` or `preview`. */
  releaseState: string;
  /** The language profile; absent on a writer that is not a language SDK's (`isSdkTargetWriter`). */
  languageProfile?: ISupportMatrixLanguageProfile;
}

/** An honoured config key that asks for a migration guide. */
export interface ISupportMatrixMigrationKey {
  /** The key, such as `targets.typescript.options.node_migration`. */
  key: string;
  /** The target the key belongs to, `node` read as `typescript`. */
  target: string;
}

/** Everything the support matrix is rendered from. */
export interface ISupportMatrixInput {
  /** The targets with a writer. */
  targets: readonly ISupportMatrixTarget[];
  /** Every artefact kind a target may write. */
  artefactKinds: readonly string[];
  /** The honoured config keys that ask for a migration guide, with the target each belongs to. */
  migrationKeys: readonly ISupportMatrixMigrationKey[];
  /** The target names the config knows that have no writer. */
  targetsWithoutWriter: readonly string[];
}
