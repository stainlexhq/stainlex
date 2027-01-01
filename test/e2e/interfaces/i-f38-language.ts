import type { ISurfaceReader } from '@stainlex/surface';

import type { ReleaseExtraFile } from '../../../packages/release/src/interfaces/i-release-extra-file.js';

/** What differs between the languages in F38's acceptance: how the SDK is built, released and read. */
export interface IF38Language {
  /** The target's name in `stainlex.yml`; its SDK is built to `out/<target>`. */
  readonly target: string;
  /** The release-please `release-type`. */
  readonly releaseType: string;
  /** The release config's `extra-files`: the version files the release type does not bump by itself. */
  readonly extraFiles: readonly ReleaseExtraFile[];
  /** Every file of the SDK that holds its version, and a pattern whose whole match is that version. */
  readonly versionFiles: Readonly<Record<string, RegExp>>;
  /** Reads the SDK's public surface. */
  readonly reader: ISurfaceReader;
  /** One break that renaming the `Account` model causes, as `<target>:<symbol>`. */
  readonly renameBreak: string;
}
