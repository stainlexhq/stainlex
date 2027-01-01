import { ChangeTargetKind } from '@stainlex/status';

import type { IChangeLogFilter } from '../interfaces/i-change-log-filter.js';

/** How many changes one page of the log has. */
export const changesInList = 50;

/** What the log shows when nobody chose. */
export const allChanges: IChangeLogFilter = {
  about: '',
  label: 'Everything',
  targetKinds: Object.values(ChangeTargetKind),
};

/** What the log can be narrowed to. An address with another word shows everything. */
export const changeLogFilters: readonly IChangeLogFilter[] = [
  allChanges,
  {
    about: 'incidents',
    label: 'Incidents and downtime',
    targetKinds: [ChangeTargetKind.incident, ChangeTargetKind.emergencyFile],
  },
  {
    about: 'components',
    label: 'Components and groups',
    targetKinds: [ChangeTargetKind.component, ChangeTargetKind.componentGroup],
  },
  { about: 'page', label: 'Look, settings and order', targetKinds: [ChangeTargetKind.page] },
  {
    about: 'people',
    label: 'People and keys',
    targetKinds: [ChangeTargetKind.member, ChangeTargetKind.apiToken],
  },
  { about: 'subscribers', label: 'Subscribers', targetKinds: [ChangeTargetKind.subscriber] },
];
