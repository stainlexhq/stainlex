import { ImportSource } from '../enums/import-source.enum.js';

/** How the people of an Instatus page are read, and when somebody counts as gone (F50, the import from Instatus §5). */
export const instatusPeople = {
  source: ImportSource.instatus,
  /** The most rows it gives at once. */
  pageSize: 100,
  /** What it says to a key whose role may not read them (raw 20 §1). */
  refusalCode: 'role_not_allowed',
  /** More missing people than this share of those who came from there cannot be believed: the list is broken, and not everybody left. */
  believedShare: 0.5,
  /** So few are believed whatever their share is: on a small page one or two are half of it. */
  believedAlways: 3,
  /** How many subscribers are looked through at once. */
  lookedAtOnce: 500,
} as const;

/** @returns the path of a page of the list, from 1. Only whoever is confirmed is asked for. */
export function toInstatusPeoplePath(pageId: string, page: number, pageSize: number): string {
  return `/v2/${encodeURIComponent(pageId)}/subscribers?status=confirmed&per_page=${String(pageSize)}&page=${String(page)}`;
}
