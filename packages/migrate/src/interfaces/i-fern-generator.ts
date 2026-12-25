import type { IJsonObject } from '@stainlex/config';

import type { IFernGeneratorOutput } from './i-fern-generator-output.js';
import type { IFernReviewers } from './i-fern-reviewers.js';

/**
 * One `groups.<name>.generators[]` entry of `generators.yml`
 * (https://buildwithfern.com/learn/sdks/legacy/reference/generators-yml, retrieved 2026-12-24).
 */
export interface IFernGenerator {
  /** `name`: the generator package, such as `fernapi/fern-python-sdk`. */
  name: string;
  /** `version`: the generator version, which pins Fern's generator and not stainlex's. */
  version: string | null;
  /** `config`: the generator's own options; the CLI generator keeps `binaryName` here. */
  config: IJsonObject;
  /** `output`, or `null` when the generator names none. */
  output: IFernGeneratorOutput | null;
  /** `github.repository`, such as `your-org/your-repo-name`. */
  githubRepository: string | null;
  /** `github.mode`: `release` (the default), `pull-request` or `push`. */
  githubMode: string | null;
  /** `github.reviewers`. */
  reviewers: IFernReviewers;
  /** The 1-based line of the entry, so a finding points at it. */
  line: number;
}
