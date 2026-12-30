import { IncidentState } from '../../packages/status/src/enums/incident-state.enum.js';
import { MemberRole } from '../../packages/status-server/src/enums/member-role.enum.js';
import type { FeedWorld } from '../../packages/status-server/src/test-support/feed-world.spec-support.js';
import { recordedFeeds } from '../../packages/status/src/test-support/recorded-feeds.spec-support.js';
import { signInWithLink } from './status-access-doors.ts';
import type { IAdminState } from './status-access-screens.ts';
import type { AdminVisitor } from './status-access-visitor.ts';

/** When the recorded check fails and its draft is there, and when it has passed for long enough; in minutes. */
const [firstMinute, draftMinute, recoveredMinute] = [5, 15, 40];

/** Opens the only incident there is. */
async function openIncident({ screens }: FeedWorld, visitor: AdminVisitor): Promise<void> {
  const states = Object.values(IncidentState);
  const [incident] = await screens.content.incidents.list('page', { states, limit: 1 });
  await visitor.open(`/incidents/${incident?.id ?? ''}`);
}

/** Lets the monitor ask again, so that its next failure waits as a draft. */
async function switchAutomaticOff({ screens }: FeedWorld): Promise<void> {
  const { id } = await screens.find('Payments API');
  await screens.content.components.change(screens.asMember('owner'), id, { isAutomatic: false });
}

/**
 * Lists what the screens show of a failure that the monitor found by itself (F50, task 1764), in its order.
 *
 * @param world - an admin whose monitor has not reported yet.
 * @returns the states: a draft, the incident once a person published it, and the offer to resolve it.
 */
export function listDraftStates(world: FeedWorld): IAdminState[] {
  return [
    {
      name: 'Component that publishes without asking',
      visit: async (visitor): Promise<void> => {
        await signInWithLink(world.screens.access, visitor, MemberRole.owner);
        const { id } = await world.screens.find('Payments API');
        await visitor.open(`/components/${id}`);
        const button = 'form:has([name="isAutomatic"]) .button';
        await visitor.submit(button, { isAutomatic: true });
        await visitor.requireSight('.message');
      },
    },
    {
      name: 'Draft of the monitor',
      visit: async (visitor): Promise<void> => {
        await switchAutomaticOff(world);
        await world.play(recordedFeeds.outage, firstMinute, draftMinute);
        await signInWithLink(world.screens.access, visitor, MemberRole.owner);
        await openIncident(world, visitor);
        await visitor.requireSight('button[value="publish"]');
      },
    },
    { name: 'Home with a draft', visit: (visitor): Promise<void> => visitor.open('/') },
    {
      name: 'Incident, resolved while its checks fail',
      visit: async (visitor): Promise<void> => {
        await openIncident(world, visitor);
        await visitor.submit('button[value="publish"]');
        await openIncident(world, visitor);
        await visitor.fill('[name="state"]', { state: 'resolved' });
        await visitor.requireSight('p.when-resolved');
      },
    },
    {
      name: 'Incident, all its checks pass',
      visit: async (visitor): Promise<void> => {
        await world.play(recordedFeeds.outage, draftMinute + 1, recoveredMinute);
        await openIncident(world, visitor);
        await visitor.requireSight('.message .preview');
      },
    },
  ];
}

/**
 * Lists the state of a draft that nobody published before the failure was over.
 *
 * @param world - an admin whose monitor has not reported yet.
 * @returns the state.
 */
export function listWithdrawnStates(world: FeedWorld): IAdminState[] {
  return [
    {
      name: 'Draft of the monitor, withdrawn',
      visit: async (visitor): Promise<void> => {
        await world.play(recordedFeeds.outage, firstMinute, recoveredMinute);
        await signInWithLink(world.screens.access, visitor, MemberRole.owner);
        await openIncident(world, visitor);
        await visitor.requireSight('main form .button');
      },
    },
  ];
}
