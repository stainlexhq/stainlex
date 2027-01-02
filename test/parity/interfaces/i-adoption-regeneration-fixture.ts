import type { AcceptedDriftKind } from '@stainlex/migrate';

import type { ConflictMeasurementVerdict } from '../enums/conflict-measurement-verdict.enum.js';
import type { IExpectedRefusingCode } from './i-expected-refusing-code.js';
import type { IRegenerationRefusal } from './i-regeneration-refusal.js';
import type { ISpecPatchVariant } from './i-spec-patch-variant.js';

/**
 * One adoption fixture of the fixture matrix as task 641 adopts and regenerates it: where its pinned
 * inputs and tree are, where its custom code comes from, and what a real adoption of the pinned tree
 * gives today.
 */
export interface IAdoptionRegenerationFixture {
  /** The fixture matrix row's id. */
  fixtureId: string;
  /** The pinned spec, relative to the repository's root. */
  specPath: string;
  /** The pinned config, relative to the repository's root. */
  configPath: string;
  /** The pinned SDK tree, relative to the repository's root. */
  pinnedTree: string;
  /** The target T1 is built for, which `build --integrate` writes. */
  target: string;
  /** The config target's `production_repo`, `owner/repo`: the mirror's path and the forge's repository. */
  productionRepo: string;
  /** The pinned tree's custom-code directories (real C0), relative to its root. */
  realCustomDirectories: string[];
  /** The synthetic overlay's language directory. */
  overlayLanguage: string;
  /**
   * The `--target` selection G0's build and every `build --integrate` take (D110), for a config
   * whose other targets this workspace does not map: the workspace holds this repository's clone
   * only, and without a selection `build --integrate` refuses an enabled target with no output path
   * (F42). Absent, every enabled target is built. The config is always read as its own bytes.
   */
  selectedTargets?: string[];
  /**
   * The fixture's own versions of shared synthetic spec patches, each with its reason; empty when the
   * fixture takes the shared ten as they are.
   */
  specPatchVariants: ISpecPatchVariant[];
  /** The release files the pinned tree holds, which N0 carries as the customer's release state. */
  releaseFiles: string[];
  /** Paths C0 must hold after the layout is laid: the real custom code and the overlay's files. */
  expectedCustomPaths: string[];
  /**
   * The packages the custom code or the SDK imports that the merge vet's type check cannot resolve
   * on this machine, which each vetted build names in `Repo/MergeVetEnvironment`.
   */
  unresolvedPackages: string[];
  /**
   * The Python minor of the offline venv of the seeded wheelhouse put first on `PATH` for the run, so
   * the merge vet's and adopt's Python checks resolve the SDK's dependencies; `null` for none.
   */
  checkerPythonMinor: string | null;
  /**
   * Whether the target writes an operation's description into the SDK's source (spec patch 08);
   * `null` when patch 08 never lands, so it is unobserved.
   */
  isOperationDescriptionWritten: boolean | null;
  /**
   * Whether the target writes an operation's deprecation into the SDK's source (spec patch 10);
   * `null` when patch 10 never lands, so it is unobserved.
   */
  isOperationDeprecationWritten: boolean | null;
  /** Where the regenerations stop building, or `null` when all 10 build. */
  regenerationRefusal: IRegenerationRefusal | null;
  /** The regenerations that conflict and open a review, in order. */
  conflictedRegenerations: number[];
  /** What the D15 measurement says of the fixture's regenerations that built (task 643). */
  conflictVerdict: ConflictMeasurementVerdict;
  /**
   * The `Adoption/*` Errors that refuse a real adoption whose G0 is the pinned tree itself, each with
   * its count: the public drift that is not accepted. Empty when the pinned tree is adopted.
   */
  pinnedTreeRefusals: IExpectedRefusingCode[];
  /**
   * How many differences of that adoption's public surface are accepted, by kind, in the order the
   * report lists them (D277, D279).
   */
  pinnedTreeAcceptedCounts: Array<[AcceptedDriftKind, number]>;
  /**
   * Which of the SDK's paths are its source: `src/…` for TypeScript and Python, every `.go` file for a
   * Go module, whose source sits at the repository's root beside `README.md`, `api.md` and
   * `.stats.yml`. The overlay's edits, the patch 04, 08 and 10 checks and the new endpoint's files
   * are counted among these paths only.
   */
  sourcePathPattern: RegExp;
  /** How the layout was built, as the report labels it. */
  layoutNote: string;
}
