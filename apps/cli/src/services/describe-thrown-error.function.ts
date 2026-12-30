import { DomainException, stripUrlCredentials } from '@stainlex/diagnostics';

/** Where this module runs from: in the published package `dist/`, which holds `stainlex.mjs` and all its chunks. */
const installationUrl = new URL('.', import.meta.url).href;

/**
 * Whether an error means that a file of stainlex itself is gone, as when an upgrade replaced the package under a
 * process that stays up (`mcp`, `lint --watch`, `docs`) and then loads a chunk it had not needed yet.
 *
 * @param error - what was thrown.
 * @returns `true` for Node's `ERR_MODULE_NOT_FOUND` about a file in stainlex's own directory. A missing file of the
 *   user's, or a missing package, for which Node gives no address, is not one.
 */
function isInstallationReplaced(error: unknown): error is Error {
  return (
    error instanceof Error &&
    'code' in error &&
    error.code === 'ERR_MODULE_NOT_FOUND' &&
    'url' in error &&
    String(error.url).startsWith(installationUrl)
  );
}

/**
 * Words what a run threw, for stderr.
 *
 * @param error - what was thrown.
 * @param debug - `--debug`: add the stack trace of a fault that is not a deliberate failure.
 * @returns the lines, ending in a newline: a deliberate failure's own message; for a file of stainlex's own that is
 *   gone, that a restart mends it; else an internal error, without the credentials of a URL in it.
 */
export function describeThrownError(error: unknown, debug: boolean): string {
  if (error instanceof DomainException) {
    return `error: ${error.message}\n`;
  }
  if (isInstallationReplaced(error)) {
    const stack = debug ? `${String(error.stack)}\n` : '';
    return `error: stainlex was replaced while it was running. Restart it.\n${stack}`;
  }
  const message = error instanceof Error ? error.message : String(error);
  const detail =
    debug && error instanceof Error
      ? (error.stack ?? message)
      : 'Run again with --debug for the stack trace.';
  return stripUrlCredentials(`internal error: ${message}\n${detail}\n`);
}
