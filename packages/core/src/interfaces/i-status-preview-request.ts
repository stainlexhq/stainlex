import type { IApiPreviewFile } from '@stainlex/status-server';

import type { IStatusPublishRequest } from './i-status-publish-request.js';

/** Where a preview goes, and which folder it must stay out of (F50, design appendix §C). */
export interface IPreviewFolder {
  /** The page's own store: `publishTo` of `status.yml`; `undefined` when a computer without the file does not know it. */
  publishTo: string | undefined;
  /** The absolute folder of `status.yml`, which a store such as `./page` is in. */
  configDirectory: string;
  /** The absolute folder to write the page to. */
  folder: string;
}

/** What `status preview` is asked to do (F50, design appendix §C). */
export interface IStatusPreviewRequest
  extends
    IPreviewFolder,
    Pick<IStatusPublishRequest, 'databasePath' | 'publicUrl' | 'subscriberUrl'> {
  /** The page's own store, which has the team's images. It is only read. */
  publishTo: string;
}

/** What `status preview --admin` writes to a folder. */
export interface IStatusAdminPreviewRequest extends IPreviewFolder {
  /** The files, as the admin gave them. */
  files: readonly IApiPreviewFile[];
}
