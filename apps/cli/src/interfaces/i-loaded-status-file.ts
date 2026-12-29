import type { IStatusConfigLoad } from '@stainlex/status';

/** `status.yml` as a command on the host read it (F50, design appendix §B). It holds secrets, so it is never printed. */
export interface ILoadedStatusFile extends IStatusConfigLoad {
  /** The absolute path of the file. */
  path: string;
  /** Its folder, which a store such as `./page` is in. */
  directory: string;
}
