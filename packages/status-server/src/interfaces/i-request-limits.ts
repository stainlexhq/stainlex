import type { IRefusalWords } from './i-refusal-words.js';

/**
 * What a form with files may send (F50, design part 3 §15). Only somebody who is signed in gets this much room; the body of
 * anybody else is not read.
 */
export interface IUploadLimits {
  /** The most bytes of a body, all files together. */
  maxBodyBytes: number;
  /** How long the body may take to arrive, also over a slow line. */
  bodyTimeoutMs: number;
  /** What to say about a body that is larger. */
  tooLargeWords: IRefusalWords;
}

/** How large a request may be and how long it may take (F50, design part 3 §15). */
export interface IRequestLimits {
  /** The most bytes of a body. */
  maxBodyBytes: number;
  /** How long the body may take to arrive. */
  bodyTimeoutMs: number;
  /** How long the guard and the route may take together. */
  answerTimeoutMs: number;
}
