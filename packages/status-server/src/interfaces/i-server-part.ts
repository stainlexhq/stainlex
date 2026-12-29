import type { StatusConfigPart } from '@stainlex/status';

import type { ServerJob } from '../enums/server-job.enum.js';

/** Something that can stop working and of which the team then hears: a part of `status.yml`, or a job of the server. */
export type ServerPart = StatusConfigPart | ServerJob;
