/** What the change log calls the batches of an import (F50, design part 3 §13). */
export const importActions = {
  /** Groups of components came over. */
  groups: 'importGroups',
  /** Components came over. */
  components: 'importComponents',
  /** The uptime of past days came over. */
  days: 'importDays',
  /** Incidents came over. */
  incidents: 'importIncidents',
  /** Planned downtime came over. */
  downtimes: 'importDowntimes',
  /** What the components showed was worked out again, after the incidents. */
  spans: 'importSpans',
  /** Templates came over. */
  templates: 'importTemplates',
} as const;
