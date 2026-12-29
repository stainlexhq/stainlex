import { isS3Path, loadAwsS3Adapter } from '@stainlex/monitor-runners';

/**
 * Loads the modules a monitor that stays up (`monitor daemon`, `monitor serve`) would otherwise import while it works.
 * Called before its first work, so an upgrade that replaces the installed files under it cannot break a later load.
 *
 * @param locations - where the run keeps its history, dashboard, state and reports; `null` for one it does not keep.
 * @returns once they are loaded.
 * @remarks
 * The AWS SDK is the only one: everything else the monitor runs is loaded with it. An import that fails is not
 * reported here: the store's first call fails the same way and is reported as an unwritable history.
 */
export async function loadForLongRun(locations: ReadonlyArray<string | null>): Promise<void> {
  if (locations.some((location) => location !== null && isS3Path(location))) {
    await loadAwsS3Adapter().catch(() => undefined);
  }
}
