import type { IClock } from '@stainlex/writer-kit';

import { CommandTimeService } from './services/command-time.service.js';
import { DowntimeWindowService } from './services/downtime-window.service.js';
import { LocalTimeService } from './services/local-time.service.js';
import { PageTimeService } from './services/page-time.service.js';
import { TypedWindowService } from './services/typed-window.service.js';
import { WindowReadBackService } from './services/window-read-back.service.js';

/**
 * Builds what reads the times of a command line (F50, design part 2 §8.1), over the readers the admin's forms use.
 *
 * @param clock - the only source of now.
 * @returns the reader.
 */
export function createCommandTimeService(clock: IClock): CommandTimeService {
  const localTime = new LocalTimeService(clock);
  const reader = new TypedWindowService(clock, localTime);
  const readBacks = new WindowReadBackService();
  const windows = new DowntimeWindowService(reader, readBacks, localTime, new PageTimeService());
  return new CommandTimeService({ clock, localTime, reader, windows, readBacks });
}
