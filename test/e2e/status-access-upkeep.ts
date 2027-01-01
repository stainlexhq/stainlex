import type { IRestoreFindings } from '../../packages/status/src/interfaces/i-restore-findings.js';
import { EmergencyAction } from '../../packages/status/src/enums/emergency-action.enum.js';
import { MemberRole } from '../../packages/status-server/src/enums/member-role.enum.js';
import type { IAdminHandlerOptions } from '../../packages/status-server/src/interfaces/i-admin-handler-options.js';
import { RestoreMarkService } from '../../packages/status-server/src/services/restore-mark.service.js';
import { signInWithLink } from './status-access-doors.ts';
import { type IAdminContent, type IAdminState, plain } from './status-access-screens.ts';
import type { StatusAdminStage } from './status-admin-stage.ts';

/** What the public page showed and the backup lacks, one of each kind. */
const findings: IRestoreFindings = {
  incidents: [
    { id: 'incident0001', name: 'Card payments', isDowntime: false },
    { id: 'downtime0001', name: 'Upgrade', isDowntime: true },
  ],
  groups: [{ id: 'groupoftwo01', name: 'Front' }],
  components: [{ id: 'component001', name: 'Reports' }],
  linkedPages: [{ id: 'linkedpage01', name: 'Payments' }],
  unknownPageCount: 3,
  ownChanges: [{ id: 'one', texts: ['Written meanwhile'] }],
  silentDowntimes: [{ id: 'downtime0002', name: 'Router change' }],
  lostRecords: [{ id: 'component002', name: 'Sandbox' }],
};

/** An admin that can say what a restore has lost. */
export const upkeepOptions: Partial<IAdminHandlerOptions> = {
  restoreCatchUp: { readFindings: () => Promise.resolve(findings) },
};

/** Puts two changes that did not fit into the database, as the intake does: one that says what it is, and one that does not. */
async function addConflicts(
  { screens }: StatusAdminStage,
  { plannedId }: IAdminContent,
): Promise<void> {
  const { clock, server } = screens.access;
  const finish = {
    ...{ schemaVersion: 1, at: clock.now().toISOString(), generator: '9.9.9', pageId: 'page' },
    ...{ id: 'finish000001', incidentId: plannedId, action: EmergencyAction.finishDowntime },
    fields: { message: 'All **done**.' },
  };
  const entries: ReadonlyArray<readonly [string, string, string]> = [
    ['finish000001', 'it is over.', JSON.stringify(finish)],
    ['broken000001', 'it cannot be read.', JSON.stringify('<html>Bad gateway</html>')],
  ];
  await server.store.outsideWrites.write(
    entries.map(([id, reason, documentJson]) => ({
      sql: `INSERT INTO emergencyEntry (id, state, reason, documentJson, seenAt) VALUES (?1, 'conflict', ?2, ?3, ?4)`,
      values: [id, reason, documentJson, clock.now().getTime()],
    })),
  );
}

/** Marks the page as restored from a backup, and as caught up with the public one. */
async function markRestored({ screens }: StatusAdminStage): Promise<void> {
  const { clock, parts, server } = screens.access;
  await new RestoreMarkService(server.store, clock, parts.random).markRestored('page');
  await server.store.outsideWrites.write([
    { sql: 'UPDATE publication SET takenInAt = 1', values: [] },
  ]);
}

/** @returns the page about the API, with a search, a call, and an answer to a key that does not work. */
function listApiStates(): IAdminState[] {
  return [
    plain('API', '/api'),
    plain('API, a search', '/api?q=component'),
    plain('API, nothing found', '/api?q=nothing-like-this'),
    plain('API, a call', '/api?call=listComponents'),
    {
      name: 'API, the answer to a call',
      visit: async (visitor): Promise<void> => {
        await visitor.open('/api?call=listComponents');
        await visitor.browser.evaluate(
          "document.querySelector('.key-input').value = 'no-key-of-this-page'; document.querySelector('[data-trial-send]').click()",
        );
        await visitor.requireSight('[data-trial-answer]');
      },
    },
  ];
}

/** @returns what somebody sees who may only look. */
function listViewerStates(stage: StatusAdminStage, content: IAdminContent): IAdminState[] {
  return [
    {
      name: 'Home of a viewer',
      visit: (visitor): Promise<void> =>
        signInWithLink(stage.screens.access, visitor, MemberRole.viewer),
    },
    plain('Incident of a viewer', `/incidents/${content.incidentId}`),
    plain('Downtime of a viewer', `/downtime/${content.plannedId}`),
    plain('Components of a viewer', '/components'),
    plain('Component of a viewer', `/components/${content.componentId}`),
    plain('Conflicts of a viewer', '/log'),
  ];
}

/**
 * Lists the screens about looking after the page: the API, changes made without the admin that did not fit, what a viewer
 * sees, and a page that came back from a backup.
 *
 * @param stage - an admin with {@link upkeepOptions}, whose owner is signed in.
 * @param content - what `fillAdmin` made.
 * @returns the states, in this order.
 */
export function listUpkeepStates(stage: StatusAdminStage, content: IAdminContent): IAdminState[] {
  return [
    ...listApiStates(),
    {
      name: 'Change log with conflicts',
      visit: async (visitor): Promise<void> => {
        await addConflicts(stage, content);
        await visitor.open('/log');
        await visitor.unfold('#conflicts details');
        await visitor.requireSight('#conflicts .preview');
      },
    },
    plain('Home with conflicts', '/'),
    ...listViewerStates(stage, content),
    {
      name: 'Change log, a conflict settled',
      visit: async (visitor): Promise<void> => {
        await signInWithLink(stage.screens.access, visitor, MemberRole.owner);
        await visitor.open('/log');
        await visitor.submit('#conflicts button[value="discard"]');
        await visitor.requireSight('.message');
      },
    },
    {
      name: 'Home of a restored page',
      visit: async (visitor): Promise<void> => {
        await markRestored(stage);
        await signInWithLink(stage.screens.access, visitor, MemberRole.owner);
        await visitor.requireSight('main form.panel-footer .button');
      },
    },
  ];
}
