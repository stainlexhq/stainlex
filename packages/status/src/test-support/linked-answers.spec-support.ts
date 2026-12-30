/**
 * Answers of other status pages, cleaned: the keys `/api/v2` has on each maker's pages (raw 15 §9, raw 17 §4) with example
 * values, and no text of any real page. A page of each maker, well, and what changes on it for each state.
 */

/** A page's `page` key, as Statuspage, incident.io and openstatus serve it. */
const statuspagePage = {
  id: 'abc123def456',
  name: 'Example',
  url: 'https://status.example.com',
  time_zone: 'Etc/UTC',
  updated_at: '2026-12-30T10:00:00.000Z',
};

/** An incident that is open, with the keys of the file and the given impact. */
export function describeOpenIncident(impact: string): object {
  return {
    id: 'inc000000001',
    name: 'Some incident of theirs',
    status: 'investigating',
    impact,
    created_at: '2026-12-30T09:00:00.000Z',
    components: [],
  };
}

/** Statuspage: all keys, well. */
export const statuspageSummary = JSON.stringify({
  page: statuspagePage,
  components: [{ id: 'cmp000000001', name: 'API', status: 'operational' }],
  incidents: [],
  scheduled_maintenances: [],
  status: { indicator: 'none', description: 'All Systems Operational' },
});

/** incident.io: no `time_zone`, no `scheduled_maintenances`, and no `incidents` while there is none. */
export const incidentIoSummary = JSON.stringify({
  page: { id: 'abc123def456', name: 'Example', url: 'https://status.example.com' },
  components: [{ id: 'cmp000000001', name: 'API', status: 'operational' }],
  status: { indicator: 'none', description: 'We are fully operational' },
});

/** openstatus: all keys, with one incident that is open. */
export const openstatusSummary = JSON.stringify({
  page: statuspagePage,
  components: [{ id: 'cmp000000001', name: 'API', status: 'degraded_performance' }],
  incidents: [describeOpenIncident('minor')],
  scheduled_maintenances: [],
  status: { indicator: 'minor', description: 'Minor Service Outage' },
});

/** Oracle: only `status.json`, a `page` without `id` and `url`, and a `description` of its own. */
export const oracleStatus = JSON.stringify({
  page: { name: 'Example Cloud', updated_at: '2026-12-30T10:00:00.000Z' },
  status: { indicator: 'none', description: 'Normal Performance' },
});

/** stainlex: what its `summary.json` says, and the `live.json` that goes with it. */
export const stainlexSummary = JSON.stringify({
  page: statuspagePage,
  components: [{ id: 'cmp000000001', name: 'API', status: 'operational' }],
  incidents: [],
  scheduled_maintenances: [],
  status: { indicator: 'none', description: 'All Systems Operational' },
});

/** @returns a stainlex `live.json` that was written at the given time. */
export function describeLiveFile(checkedAt: Date): string {
  return JSON.stringify({ serial: 7, checkedAt: checkedAt.toISOString(), writer: 'writer0001' });
}

/** What an address that is not a status page often answers with 200 (raw 17 §4). */
export const htmlAnswer =
  '<!doctype html><html><head><title>Status</title></head><body>Hello</body></html>';
