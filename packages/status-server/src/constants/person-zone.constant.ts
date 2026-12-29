/**
 * Today's names of zones that browsers still report by an old one, so that nobody reads the name of a city that is gone.
 *
 * @remarks
 * Chrome says `Asia/Calcutta` to a computer in Kolkata. Both names are the same zone to every runtime.
 */
export const currentZoneNames: ReadonlyMap<string, string> = new Map([
  ['America/Buenos_Aires', 'America/Argentina/Buenos_Aires'],
  ['America/Godthab', 'America/Nuuk'],
  ['Asia/Calcutta', 'Asia/Kolkata'],
  ['Asia/Katmandu', 'Asia/Kathmandu'],
  ['Asia/Rangoon', 'Asia/Yangon'],
  ['Asia/Saigon', 'Asia/Ho_Chi_Minh'],
  ['Atlantic/Faeroe', 'Atlantic/Faroe'],
  ['Europe/Kiev', 'Europe/Kyiv'],
]);

/** What the admin says about whose time a screen shows (F50, look guide §9). */
export const personZoneWords = {
  own: (place: string): string => `Your time: ${place}`,
  page: (place: string): string => `The page's time: ${place}`,
  ownInSentence: (place: string): string => `your time (${place})`,
  pageInSentence: (place: string): string => `the page's time (${place})`,
  /** Said once on a screen, under its heading. */
  times: (zone: string): string => `Times are ${zone}.`,
  /** Said beside that where the page shows readers another time. */
  readersSee: (zone: string): string => ` Readers see them in ${zone}.`,
  /** Said beside a heading, where there is little room. */
  short: (place: string): string => (place === 'UTC' ? place : `${place} time`),
  choose: 'You type times in the time of',
};
