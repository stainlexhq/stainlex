import type { IStatusImportRequest } from '@stainlex/core';

import type { IStatusImportCommandWords } from '../interfaces/i-status-import-command-words.js';

/** The services that a status page can be imported from, as the command names them. */
export type StatusImportSource = IStatusImportRequest['source'];

/** The words of `stainlex status import` for each service (F50, design appendix §C). */
export const statusImportCommandWords: Readonly<
  Record<StatusImportSource, IStatusImportCommandWords>
> = {
  statuspage: {
    summary: 'Import your page from Atlassian Statuspage.',
    description:
      'Import your page from Atlassian Statuspage: its settings, components, uptime, incidents, planned downtime, templates and subscribers. The API key comes from the variable STATUSPAGE_API_KEY. Nobody is sent anything. Run it again to bring over what is new: what you changed here stays.',
    oldSubscribers:
      'what to do with people added before 29 February 2024, perhaps without being asked',
    start:
      'Reading your page at Statuspage, about one question each second. You can stop this: the next run goes on from there.',
  },
  instatus: {
    summary: 'Import your page from Instatus.',
    description:
      'Import your page from Instatus: its settings, components, uptime, incidents, planned downtime, templates and confirmed subscribers. The API key comes from the variable INSTATUS_API_KEY, and needs more than the role Editor to read the subscribers. Nobody is sent anything. Run it again to bring over what is new: what you changed here stays.',
    oldSubscribers: 'what to do with the people of the old page, who may never have been asked',
    start:
      'Reading your page at Instatus, about one question in three seconds. You can stop this: the next run goes on from there.',
  },
};
