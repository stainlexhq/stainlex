import type {
  IPublishTarget,
  ISignUpSettings,
  IStatusModule,
  IStatusStore,
  PagePreviewService,
} from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

/** What `GET P/preview` draws the page with (F50, appendix §D). */
export interface IApiPreviewParts {
  /** The store of the open status database. */
  store: IStatusStore;
  /** The public store, which is only read: it has the images and the old pages the database cannot draw. */
  publishTarget: Pick<IPublishTarget, 'readBytes'>;
  /** Makes the publisher, so that a preview has the very files a pass would write. */
  statusModule: Pick<IStatusModule, 'createStorePublish'>;
  /** Makes the public model alone. */
  previews: Pick<PagePreviewService, 'readModel'>;
  /** Where readers open the page; `null` when `status.yml` does not say. */
  publicUrl: string | null;
  /** Where readers sign up for emails, from `status.yml`; without it they cannot. */
  signUp?: ISignUpSettings | undefined;
  /** The version of stainlex. */
  generator: string;
  /** The only source of now. */
  clock: IClock;
}
