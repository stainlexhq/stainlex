import type { IStatusConfigFile } from './i-status-config-file.js';

/** Everything the settings of the status page are read from (F50, design appendix §B). */
export interface IStatusConfigSource extends IStatusConfigFile {
  /** The absolute folder that a store such as `./page` is in. */
  directory: string;
  /** The environment the `{{env.NAME}}` references are read from. */
  environment: Readonly<Record<string, string | undefined>>;
}
