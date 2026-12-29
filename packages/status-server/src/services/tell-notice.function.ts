import type { TeamNotice } from '@stainlex/status';

import type { ITeamAlert } from '../interfaces/i-team-alert.js';
import type { ITimePartParts } from '../interfaces/i-time-part-parts.js';
import { toTeamAlert } from './team-notice-text.function.js';

/**
 * Tells the team one thing, unless another server does. What nobody could be told is told again in a minute.
 *
 * @param notice - what there is to tell.
 * @param parts - what tells the team, and remembers what it was told.
 * @returns the message; `null` when another server has it.
 */
export async function tellNotice(
  notice: TeamNotice,
  {
    alerts,
    adminUrl,
    clockServices,
  }: Pick<ITimePartParts, 'alerts' | 'adminUrl' | 'clockServices'>,
): Promise<ITeamAlert | null> {
  const { teamReminders } = clockServices;
  if (!(await teamReminders.claim(notice))) return null;
  const alert = toTeamAlert(notice, adminUrl);
  const isHeard = await alerts.tell(alert);
  if (!isHeard && alerts.hasChannels) await teamReminders.giveBack(notice);
  return alert;
}
