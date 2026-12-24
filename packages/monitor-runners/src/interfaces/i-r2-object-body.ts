import type { IR2Object } from './i-r2-object.js';

/** An R2 object read with its body (F48 M17, R2-WORKERS `R2ObjectBody`): only the member the history store reads. */
export interface IR2ObjectBody extends IR2Object {
  /** Reads the body as UTF-8 text. */
  text(): Promise<string>;
}
