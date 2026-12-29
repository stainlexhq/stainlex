import type { IStatusPublishRequest } from './i-status-publish-request.js';

/** What `status preview` is asked to do (F50, design appendix §C). */
export interface IStatusPreviewRequest extends Pick<
  IStatusPublishRequest,
  'databasePath' | 'publicUrl'
> {
  /** The page's own store, which has the team's images: `publishTo` of `status.yml`. It is only read. */
  publishTo: string;
  /** The absolute folder of `status.yml`, which a store such as `./page` is in. */
  configDirectory: string;
  /** The absolute folder to write the page to. */
  folder: string;
}
