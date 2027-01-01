import type { ComponentListService } from '../services/component-list.service.js';
import type { EventBlockService } from '../services/event-block.service.js';
import type { EventListService } from '../services/event-list.service.js';
import type { LinkedPageListService } from '../services/linked-page-list.service.js';
import type { SignUpFormService } from '../services/sign-up-form.service.js';

/** What draws the panels of the front page. */
export interface IFrontPageDrawings {
  /** An incident or a downtime in full. */
  readonly blocks: EventBlockService;
  /** Planned and past events. */
  readonly lists: EventListService;
  /** The parts with their uptime. */
  readonly components: ComponentListService;
  /** The other status pages the team lists, with their states. */
  readonly linkedPages: LinkedPageListService;
  /** The sign-up for emails. */
  readonly signUp: SignUpFormService;
}
