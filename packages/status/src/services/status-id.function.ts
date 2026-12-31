import type { IRandom } from '@stainlex/writer-kit';

import { newStatusIdPattern } from '../constants/status-id-pattern.constant.js';
import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/** The characters of an id, as in Statuspage's. */
const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** The length of an id made here, as in Statuspage's. An imported one may be longer. */
const idLength = 12;

/**
 * Makes an id for a row, a change or a lease's holder (F50, appendix §A).
 *
 * @param random - the source of the id's characters. An id is no secret: it must not give access to anything.
 * @returns 12 lower-case letters and digits.
 */
export function createStatusId(random: IRandom): string {
  return Array.from({ length: idLength }, () =>
    alphabet.charAt(Math.floor(random.nextFloat() * alphabet.length)),
  ).join('');
}

/**
 * Refuses ids that a new incident or update cannot have (F50, design part 1 §5.4).
 *
 * @remarks
 * A page written without the admin has already given its incident an id, and its readers an address with it, so that id is
 * taken over as it is, or refused, and never replaced. The id of a deleted incident whose downtime still counts is in use
 * too: a new incident under it would replace that downtime with its own.
 *
 * @param reader - the content write's reader.
 * @param ids - the ids, made here or chosen before.
 * @throws {ChangeRefusedException} when one is not 12 lower-case letters and digits, or is in use.
 */
export async function assertIdsFree(reader: IStatusReader, ids: readonly string[]): Promise<void> {
  const isReadable = ids.every((id) => newStatusIdPattern.test(id));
  if (!isReadable) throw new ChangeRefusedException(ChangeRefusal.idUnreadable);
  const takenIds = await reader.readAll<object>({
    sql: `SELECT id FROM incident WHERE id IN (SELECT value FROM json_each(?1))
  UNION ALL SELECT id FROM incidentUpdate WHERE id IN (SELECT value FROM json_each(?1))
  UNION ALL SELECT claimedBy FROM componentClaim WHERE claimedBy IN (SELECT value FROM json_each(?1))`,
    values: [JSON.stringify(ids)],
  });
  if (takenIds.length > 0) throw new ChangeRefusedException(ChangeRefusal.idTaken);
}
