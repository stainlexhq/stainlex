/**
 * One Stainless config the import renames and rewrites (M19 design appendix §5.2, C1 and C2).
 */
export interface IStainlessConfigMove {
  /** The Stainless config, absolute. */
  sourcePath: string;
  /** Its stainlex name in the same directory, absolute. */
  destinationPath: string;
  /** The source's text as read. */
  sourceText: string;
  /** The text the destination holds: the source with only the modeline and the node rename changed. */
  text: string;
}
