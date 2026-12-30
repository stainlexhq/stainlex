import type { HomeRestoredService } from '../services/home-restored.service.js';
import type { HomeContextService } from '../services/home-context.service.js';
import type { HomeTroubleService } from '../services/home-trouble.service.js';
import type { HomeUntoldService } from '../services/home-untold.service.js';
import type { HomeWaitingService } from '../services/home-waiting.service.js';
import type { IncidentPageService } from '../services/incident-page.service.js';

/** What finds each part of Home (F50, design part 2 §9.1). */
export interface IHomeServices {
  /** Reads the page and its components. */
  views: Pick<IncidentPageService, 'readView'>;
  /** What an owner has to look at after a restore. */
  restored: HomeRestoredService;
  /** What is wrong now. */
  troubles: HomeTroubleService;
  /** What waits for a person. */
  waiting: HomeWaitingService;
  /** What people were not told of, because it was published without the admin. */
  untold: HomeUntoldService;
  /** The second column: what is planned, what is left to set up, and how the server does. */
  context: HomeContextService;
}
