import type { IPreparedOutput } from '@stainlex/writer-kit';

/** What is reported about the scaffold files a target did not write (M20 task 1554). */
export type IKeptScaffoldReport = Pick<
  IPreparedOutput,
  'keptScaffolds' | 'halfWrittenScaffoldPaths'
>;
