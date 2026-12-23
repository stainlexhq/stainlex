import type { GoReadmeBlock } from '../enums/go-readme-block.enum.js';

/** Where a README section's text takes a code block, and how the line before it reads with one. */
export interface IGoReadmeBlockAnchor {
  /** The line of the section's text the block follows, as the text without a block writes it. */
  line: string;
  /** That line as the pinned README writes it before a block: the sentence ends in a colon. */
  lineBeforeBlock: string;
  /** The block. */
  block: GoReadmeBlock;
}
