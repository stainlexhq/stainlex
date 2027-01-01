/** How the people of an Instatus page are read, and when somebody counts as gone (F50, the import from Instatus §5). */
export const instatusPeople = {
  /** More missing people than this share of those who came from there cannot be believed: the list is broken, and not everybody left. */
  believedShare: 0.25,
  /** So few are believed whatever their share is: on a small page one or two are a large part of it. */
  believedAlways: 3,
  /** How many subscribers are looked through at once. */
  lookedAtOnce: 500,
} as const;

/** @returns the path of a page of the list, from 1. Only whoever is confirmed is asked for. */
export function toInstatusPeoplePath(pageId: string, page: number, pageSize: number): string {
  return `/v2/${encodeURIComponent(pageId)}/subscribers?status=confirmed&per_page=${String(pageSize)}&page=${String(page)}`;
}
