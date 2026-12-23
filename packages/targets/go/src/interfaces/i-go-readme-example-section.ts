import type { ReadmeSectionKind } from '@stainlex/writer-kit';

import type { IGoReadmeBlockAnchor } from './i-go-readme-block-anchor.js';

/** A README section that holds code blocks calling an SDK method. */
export interface IGoReadmeExampleSection {
  /** The section's kind. */
  kind: ReadmeSectionKind;
  /** The section's heading, as the Note `Unsupported/ReadmeBlockOmitted` names it. */
  heading: string;
  /** The places its text takes a block, in text order. */
  anchors: readonly IGoReadmeBlockAnchor[];
}
