import type { ISiteComponent } from './i-site-component.js';
import type { ISiteUptime } from './i-site-uptime.js';

/** What was worked out about one component for its public model (F50, design part 1 §4.3, part 2 §8.4). */
export interface ISiteComponentFigures
  extends Pick<ISiteComponent, 'shownStatus'>, Pick<ISiteUptime, 'uptimePercent' | 'runs'> {}
