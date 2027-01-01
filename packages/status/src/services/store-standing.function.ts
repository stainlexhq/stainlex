import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import { publishTimes } from '../constants/publish-times.constant.js';
import type { IOpenPass } from '../interfaces/i-open-pass.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IPublishStart } from '../interfaces/i-publish-start.js';
import type { IStoreListing } from '../interfaces/i-store-listing.js';
import type { IStandingContext, IStoreStanding } from '../interfaces/i-store-standing.js';

/** How many files an alert names. */
const namedFileCount = 5;

/**
 * Compares the store with its `publish.json` (F50, design part 1 §5.1). Every writer does it in this way, the admin and the
 * command line alike.
 *
 * @param manifest - what is published; `null` when nothing is.
 * @param listing - what the store holds.
 * @param context - what the writer knows.
 * @returns how the store stands.
 */
export function resolveStoreStanding(
  manifest: IPublishManifest | null,
  listing: IStoreListing,
  { notedSerial, nowMs, ownSerials }: IStandingContext,
): IStoreStanding {
  // Of one database only one pass runs at a time, so nobody waits for the last one it noted. Its file stays all the same:
  // a pass can outlive its lease, and two servers on one database are a mistake that happens.
  const isAtWork = ({ serial, startedAtMs }: IOpenPass): boolean =>
    !ownSerials.has(serial) &&
    serial !== notedSerial &&
    nowMs - startedAtMs <= publishTimes.passPatienceMs;
  const isOver = ({ serial, startedAtMs }: IOpenPass): boolean =>
    ownSerials.has(serial) || nowMs - startedAtMs > publishTimes.openPassMs;
  const openSerials = listing.openPasses.map(({ serial }) => serial);
  return {
    lastSerial: Math.max(manifest?.serial ?? 0, notedSerial, ...openSerials),
    changedKeys: listChangedKeys(manifest, listing),
    endedSerials: listing.openPasses.filter(isOver).map(({ serial }) => serial),
    isOtherAtWork: listing.openPasses.some(isAtWork),
  };
}

/**
 * Tells whether the store needs no writing: it holds what `publish.json` lists, and no pass took a higher number.
 *
 * A pass with a higher number that has not ended may be at work, or its writer may be dead and a write of it still on its way.
 * Nobody can tell the two apart. A new edition is right for both: whoever is at work is refused at its commit and starts again,
 * and a late write is refused, since the front page it meant to replace is gone.
 *
 * @param standing - how the store stands, and whether the last pass of this writer's database got to its end.
 * @param manifest - what is published.
 * @returns true when a pass that has nothing new may leave the files alone.
 */
export function isStoreRight(
  {
    changedKeys,
    isLastPassEnded,
    lastSerial,
  }: Pick<IPublishStart, 'changedKeys' | 'isLastPassEnded' | 'lastSerial'>,
  manifest: Pick<IPublishManifest, 'serial'>,
): boolean {
  return isLastPassEnded && changedKeys.length === 0 && lastSerial <= manifest.serial;
}

/**
 * Reports files that were changed and that no pass can have changed: each leaves its file in `passes/` until it has ended.
 *
 * @param standing - how the store stood before they were put back, what it held, and whether the last pass got to its end.
 * @returns one warning, or nothing.
 */
export function findForeignFiles({
  changedKeys,
  isLastPassEnded,
  listing,
}: Pick<IPublishStart, 'changedKeys' | 'isLastPassEnded' | 'listing'>): readonly IDiagnostic[] {
  if (changedKeys.length === 0 || listing.openPasses.length > 0 || !isLastPassEnded) return [];
  const named = changedKeys.slice(0, namedFileCount).join(', ');
  const others = changedKeys.length - namedFileCount;
  return [
    {
      code: 'Status/ForeignFile',
      severity: DiagnosticSeverity.warning,
      message: `Somebody else changed or deleted published files of the status page. They were put back. If nobody of your team did it, give the store of publishTo a new key. The files: ${named}${others > 0 ? ` and ${String(others)} more` : ''}.`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    },
  ];
}

/** @returns the published files that the store does not hold, or holds in another version. */
function listChangedKeys(manifest: IPublishManifest | null, { files }: IStoreListing): string[] {
  return Object.entries(manifest?.files ?? {})
    .filter(([key, { entityTag }]) => files.get(key)?.entityTag !== entityTag)
    .map(([key]) => key);
}
