/** Places the platform's list still has under a name nobody there uses any more, by that name. Both work everywhere. */
const presentNames: ReadonlyMap<string, string> = new Map([
  ['America/Buenos_Aires', 'America/Argentina/Buenos_Aires'],
  ['Asia/Calcutta', 'Asia/Kolkata'],
  ['Asia/Katmandu', 'Asia/Kathmandu'],
  ['Asia/Rangoon', 'Asia/Yangon'],
  ['Asia/Saigon', 'Asia/Ho_Chi_Minh'],
  ['Atlantic/Faeroe', 'Atlantic/Faroe'],
  ['Europe/Kiev', 'Europe/Kyiv'],
]);

/**
 * Lists the time zones a page can have.
 *
 * @param present - the one it has, which stays in the list under the name it was saved with.
 * @returns the names, UTC first and the others by the alphabet.
 */
export function listTimeZones(present: string): readonly string[] {
  const listed = Intl.supportedValuesOf('timeZone').map((name) => presentNames.get(name) ?? name);
  const names = new Set([...listed, present]);
  names.delete('UTC');
  return ['UTC', ...[...names].sort()];
}
