import { isS3Path, loadAwsS3Adapter } from '@stainlex/monitor-runners';

/**
 * Loads the modules a process that stays up (`monitor daemon`, `monitor serve`, `status serve`) would otherwise import
 * while it works.
 * Called before its first work, so an upgrade that replaces the installed files under it cannot break a later import.
 *
 * @param locations - where the run keeps its history, dashboard, state and reports; `null` for one it does not keep.
 * @returns once they are loaded.
 * @remarks
 * This holds for modules only. The files stainlex reads as data, such as the script sandbox under `dist/tree/`, are
 * still read when they are needed, so an upgrade can still change them under a running monitor.
 *
 * The AWS SDK is the only module to load here: everything else these commands run is loaded with them. An import that fails is not
 * reported here: the store's first call fails the same way and is reported as an unwritable history.
 */
export async function loadForLongRun(locations: ReadonlyArray<string | null>): Promise<void> {
  if (locations.some((location) => location !== null && isS3Path(location))) {
    await loadAwsS3Adapter().catch(() => undefined);
  }
}
