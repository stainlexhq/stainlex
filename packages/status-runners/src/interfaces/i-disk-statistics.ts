import type { StatsFs } from 'node:fs';

/** What is asked of the file system about a disk. */
export type IDiskStatistics = Pick<StatsFs, 'bavail' | 'bsize' | 'type'>;
