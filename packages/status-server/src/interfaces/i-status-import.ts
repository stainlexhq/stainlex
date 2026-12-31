import type { IHttpRequester } from '@stainlex/monitor';
import type { IPublishTarget, IStatusContentServices, LogLine } from '@stainlex/status';
import type { IClock, IRandom } from '@stainlex/writer-kit';

import type { IGuardedFetch } from '../ports/guarded-fetch.port.js';
import type { ISecretSource } from '../ports/secret-source.port.js';
import type { ImportChoiceService } from '../services/import-choice.service.js';
import type { ImportComponentService } from '../services/import-component.service.js';
import type { ImportDowntimeService } from '../services/import-downtime.service.js';
import type { ImportIncidentService } from '../services/import-incident.service.js';
import type { ImportPageService } from '../services/import-page.service.js';
import type { ImportPreviewService } from '../services/import-preview.service.js';
import type { ImportReaderService } from '../services/import-reader.service.js';
import type { ImportReadingService } from '../services/import-reading.service.js';
import type { ImportStagingService } from '../services/import-staging.service.js';
import type { ImportStandingService } from '../services/import-standing.service.js';
import type { ImportTemplateService } from '../services/import-template.service.js';
import type { ImportSubscriberService } from '../services/import-subscriber.service.js';
import type { ImportUptimeService } from '../services/import-uptime.service.js';
import type { ImportWriteService } from '../services/import-write.service.js';

/** What the import of a page works with. */
export interface IStatusImportParts {
  /** Calls the service, and follows no redirect to another host. */
  httpRequester: IHttpRequester;
  /** The only source of now. */
  clock: IClock;
  /** Fetches the images of the old page. */
  guardedFetch: IGuardedFetch;
  /** The public store, which keeps the images. */
  publishTarget: IPublishTarget;
  /** What writes the page. */
  contents: Pick<
    IStatusContentServices,
    | 'componentDayImports'
    | 'componentImports'
    | 'eventImports'
    | 'importMerges'
    | 'pageImports'
    | 'templateImports'
  >;
  /** For the key that hides the subscribers' addresses, when the import makes the page, and the tokens of their own links. */
  secretSource: ISecretSource;
  /** Told, in one line, of an image the store did not take. */
  reportFailure: (line: LogLine) => void;
  /** For the ids of the imports and their changes. */
  random: IRandom;
}

/** The import of a page from another service (F50, design part 3 §13). */
export interface IStatusImport {
  /** Finds the page of an account, and reads it: where the screen and the command begin. */
  readings: ImportReadingService;
  /** Says how far the newest import is. */
  standings: ImportStandingService;
  /** Writes everything that was read. */
  writer: ImportWriteService;
  /** Reads an account. */
  reader: ImportReaderService;
  /** Keeps what was read until the import ends. */
  staging: ImportStagingService;
  /** Says what an import will do, before it does anything. */
  previews: ImportPreviewService;
  /** Keeps the answer to the one question an import may have. */
  choices: ImportChoiceService;
  /** Brings the settings of the page over, first of all. */
  pages: ImportPageService;
  /** Brings the groups and components over, once there is a page. */
  components: ImportComponentService;
  /** Brings the uptime of past days over, after the components. */
  uptimes: ImportUptimeService;
  /** Brings the planned downtime over, after the components. */
  downtimes: ImportDowntimeService;
  /** Brings the incidents over, after the components. Until then the page is green for what an open incident holds. */
  incidents: ImportIncidentService;
  /** Brings the templates over, after the components. */
  templates: ImportTemplateService;
  /** Brings the subscribers over, once the components are here. */
  subscribers: ImportSubscriberService;
}
