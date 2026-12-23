import type { IOutputFile } from '@stainlex/writer-kit';

import type { IPostmanAssembly } from './i-postman-assembly.js';

/** What the steps of `postman generate` produced, before anything is written (F49, design §3.1). */
export interface IPostmanGeneratedFiles {
  /** The assembled collection, for its counts. */
  assembly: IPostmanAssembly;
  /** How many spec endpoints the SDK does not configure, from the pairing. */
  endpointsNotInSdk: number;
  /** The serialised files: the collection first, then each environment. */
  files: IOutputFile[];
}
