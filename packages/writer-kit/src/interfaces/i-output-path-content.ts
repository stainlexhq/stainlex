import type { IPreparedOutput } from './i-prepared-output.js';

/** An output path and everything a build knows may be in it: its own files, and what the target's scripts left. */
export type IOutputPathContent = Pick<
  IPreparedOutput,
  'files' | 'outputPath' | 'rootPath' | 'scriptOutputs'
>;
