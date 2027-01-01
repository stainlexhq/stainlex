import type { IStatusReader } from '@stainlex/status';

/**
 * Says whether a session goes on: its person has not signed out, and nobody has ended it.
 *
 * @param reader - reads the sessions.
 * @param formToken - what every form of the session carries.
 * @param nowMs - now.
 * @returns whether it does.
 */
export async function isSessionOpen(
  reader: IStatusReader,
  formToken: string,
  nowMs: number,
): Promise<boolean> {
  const rows = await reader.readAll({
    sql: 'SELECT 1 FROM session WHERE formToken = ?1 AND expiresAt > ?2',
    values: [formToken, nowMs],
  });
  return rows.length > 0;
}
