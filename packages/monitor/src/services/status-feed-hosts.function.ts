import { statusFeedHostsKept } from '../constants/status-feed.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { IRedactionSet } from '../interfaces/i-redaction-set.js';
import type { IStatusFeedSource } from '../interfaces/i-status-feed-source.js';

/** A host name or an IPv4 address: a redacted value's braces, and an IPv6 address, are neither. */
const hostNamePattern = /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/;

/** The host name of a URL; `null` when the text is no URL or its host is not a plain name. */
function readHostName(url: string): string | null {
  const host = URL.canParse(url) ? new URL(url).hostname : '';
  return hostNamePattern.test(host) ? host : null;
}

/**
 * Whether a host name holds a secret or is the host a secret names. Redaction already removed a secret as it was
 * written; this also finds one in other letter case, which a host name has no memory of.
 */
function isFromSecret(host: string, { secrets }: IRedactionSet): boolean {
  return secrets.some(({ value }) => {
    const secret = value.toLowerCase();
    return (
      host.includes(secret) || host === readHostName(secret) || host === secret.split(/[/:?#]/)[0]
    );
  });
}

/**
 * The host names of the status feed (F50, appendix 2 §G, ruling X-5): the names only, and none that came from a secret.
 *
 * @remarks
 * A run in which every loaded check passed called every host, so its hosts replace the list. Any other run adds to it:
 * a check that was not due, or that failed before its last step, did not call them all.
 *
 * @param source - the run's redacted report, its secrets and the names of the loaded checks.
 * @param previous - the hosts the feed held before the run.
 * @returns at most `statusFeedHostsKept` names, sorted, each once; the run's own come before earlier ones when there
 *   are more.
 */
export function collectStatusFeedHosts(
  { report, redactionSet, loadedCheckNames }: IStatusFeedSource,
  previous: readonly string[],
): string[] {
  const called = report.checks
    .flatMap(({ steps }) => steps.map(({ request }) => readHostName(request?.url ?? '')))
    .filter((host): host is string => host !== null);
  const passedNames = new Set(
    report.checks
      .filter(({ status }) => status === MonitorCheckStatus.passed)
      .map(({ name }) => name),
  );
  const isListComplete = loadedCheckNames.every((name) => passedNames.has(name));
  const hosts = new Set([...called, ...(isListComplete ? [] : previous)]);
  return [...hosts]
    .filter((host) => !isFromSecret(host, redactionSet))
    .slice(0, statusFeedHostsKept)
    .sort();
}
