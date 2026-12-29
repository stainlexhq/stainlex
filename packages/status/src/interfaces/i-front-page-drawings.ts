import type { ComponentListService } from '../services/component-list.service.js';
import type { EventBlockService } from '../services/event-block.service.js';
import type { EventListService } from '../services/event-list.service.js';

/** What draws the panels of the front page. */
export interface IFrontPageDrawings {
  /** An incident or a downtime in full. */
  readonly blocks: EventBlockService;
  /** Planned and past events. */
  readonly lists: EventListService;
  /** The parts with their uptime. */
  readonly components: ComponentListService;
}
