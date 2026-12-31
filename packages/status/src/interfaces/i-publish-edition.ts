import type { PublishDeleteService } from '../services/publish-delete.service.js';
import type { PublishManifestService } from '../services/publish-manifest.service.js';
import type { PublishNumberService } from '../services/publish-number.service.js';
import type { PublishPlanService } from '../services/publish-plan.service.js';
import type { PublishWriteService } from '../services/publish-write.service.js';
import type { IPublishManifest } from './i-publish-manifest.js';
import type { ISiteModel } from './i-site-model.js';

/** One edition of the page and who makes it (F50, design part 1 §5.1): what `publish.json` says besides the files. */
export interface IPublishEdition extends Pick<
  IPublishManifest,
  'writer' | 'generator' | 'adminChangeMark'
> {
  /** The model the files were drawn from. */
  model: Pick<ISiteModel, 'serial' | 'changedAtMs' | 'page' | 'linkedPages'>;
  /** Whether a text was taken back, so that every older model goes at once; not, when left out. */
  isTextWithdrawn?: boolean;
}

/** The services that write an edition (F50, design part 1 §5.1). */
export interface IPublishEditionServices {
  /** Says which files to write. */
  readonly plans: Pick<PublishPlanService, 'selectWrites'>;
  /** Writes them. */
  readonly writes: Pick<PublishWriteService, 'writeFiles'>;
  /** Notes which files the edition drops. */
  readonly deletes: Pick<PublishDeleteService, 'noteDropped'>;
  /** Commits `publish.json`, and tells the open pages. */
  readonly manifests: PublishManifestService;
  /** Gives each pass a serial number of its own. */
  readonly numbers: Pick<PublishNumberService, 'claim' | 'release'>;
}
