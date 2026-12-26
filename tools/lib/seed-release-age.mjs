// Keeps pnpm's release-age rule in force for the offline installs that run on a seeded cache (R86).
//
// An offline install without a lockfile resolves again, from the metadata the seed left. It must choose what the seed
// chose, so both measure a version's age from one moment, the cutoff, which the first seed records beside the metadata.
// pnpm takes the rule as minutes before now, so each run passes the minutes since the cutoff, and no version published
// after it is ever chosen, however old the seed has become. npm takes the cutoff as it is, for its own cache beside pnpm's.
//
// The rule needs to know when a version was published. pnpm skips it for a package whose cached metadata is the short
// form, with no `time`, and takes the newest version. An install frozen to a lockfile writes that form while it checks
// the lockfile, so frozen seeds and the installs that read them have a cache directory of their own.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The minutes a version must be old when the cache is seeded: pnpm's own default, as in a user's bootstrap. */
const seedAgeLimitMinutes = 1440;

/** The file that records the cutoff, in the metadata cache directory. */
export const cutoffMarkerName = '.seed-cutoff';

const minuteMs = 60_000;

/** Keeps the packages' own install scripts from running: a seed only fetches. */
export const installScriptsOff = {
  npm_config_ignore_scripts: 'true',
  pnpm_config_ignore_scripts: 'true',
};

/** The folders pnpm keeps a package's metadata in, one file per package, whatever form it asked for. */
const metadataFolderPattern = /^v\d+$/u;

/**
 * Finds pnpm's cache directory among the variables, whose names Windows reports in any case.
 *
 * @param {Readonly<Record<string, string | undefined>>} environment - the process's environment.
 * @returns {readonly [string, string] | undefined} the variable's name as set and its value; none when it is not set.
 */
function findCacheDirectory(environment) {
  const found = Object.entries(environment).find(
    ([name]) => name.toLowerCase() === 'pnpm_config_cache_dir',
  );
  return found?.[1] === undefined ? undefined : [found[0], found[1]];
}

/**
 * Reads the cutoff a cache was seeded with.
 *
 * @param {string} cacheDirectory - pnpm's cache directory.
 * @returns {Date | null} the moment, or `null` when no seed recorded one.
 */
export function readSeedCutoff(cacheDirectory) {
  const markerPath = join(cacheDirectory, cutoffMarkerName);
  return existsSync(markerPath) ? new Date(readFileSync(markerPath, 'utf8').trim()) : null;
}

/**
 * Builds the variables of an install that resolves versions, offline, from a seeded cache.
 *
 * @param {Readonly<Record<string, string | undefined>>} environment - the process's environment.
 * @param {Date} now - the time of the install.
 * @returns {Record<string, string>} the age limit that puts the cutoff where the seed had it, when the cache has one; and
 *   always the setting that makes pnpm fail, not skip the rule, for a package it cannot date.
 */
export function resolveReleaseAgeEnvironment(environment, now) {
  const cacheDirectory = findCacheDirectory(environment)?.[1];
  const cutoff = cacheDirectory === undefined ? null : readSeedCutoff(cacheDirectory);
  return {
    pnpm_config_minimum_release_age_ignore_missing_time: 'false',
    ...(cutoff === null
      ? {}
      : {
          // npm takes the moment itself, and asks for the metadata with publish times whenever it is set.
          npm_config_before: cutoff.toISOString(),
          pnpm_config_minimum_release_age: String(
            Math.ceil((now.getTime() - cutoff.getTime()) / minuteMs),
          ),
        }),
  };
}

/**
 * Builds the variables of a seed that resolves versions, online. The first seed of a cache records the cutoff, and every
 * later one keeps it.
 *
 * @param {Readonly<Record<string, string | undefined>>} environment - the process's environment.
 * @param {Date} now - the time of the seed.
 * @returns {Record<string, string>} the variables, as `resolveReleaseAgeEnvironment` gives an offline install, and no
 *   install scripts.
 */
export function openSeed(environment, now) {
  const cacheDirectory = findCacheDirectory(environment)?.[1];
  if (cacheDirectory !== undefined && readSeedCutoff(cacheDirectory) === null) {
    const cutoff = new Date(now.getTime() - seedAgeLimitMinutes * minuteMs);
    mkdirSync(cacheDirectory, { recursive: true });
    writeFileSync(join(cacheDirectory, cutoffMarkerName), `${cutoff.toISOString()}\n`);
  }
  return { ...resolveReleaseAgeEnvironment(environment, now), ...installScriptsOff };
}

/**
 * Names the cache directory of the installs frozen to a lockfile, the seeds' and the tests' alike.
 *
 * @param {Readonly<Record<string, string | undefined>>} environment - the process's environment.
 * @returns {Record<string, string>} pnpm's variable for a folder beside the shared one; none when that is not set.
 */
export function resolveFrozenCacheEnvironment(environment) {
  const found = findCacheDirectory(environment);
  return found === undefined ? {} : { [found[0]]: `${found[1]}-frozen` };
}

/**
 * Lists the cached packages that the release-age rule cannot date: the metadata has no `time`, and the package changed
 * after the cutoff. pnpm itself keeps metadata without `time` for a package that has not changed since the cutoff:
 * every version in it is old enough, so the rule has nothing to refuse.
 *
 * @param {string} cacheDirectory - pnpm's cache directory.
 * @param {Date} cutoff - the seed's cutoff.
 * @returns {string[]} the metadata files, relative to the directory, in path order.
 */
export function listUndatedMetadata(cacheDirectory, cutoff) {
  return readdirSync(cacheDirectory, { recursive: true, encoding: 'utf8' })
    .map((path) => path.replaceAll('\\', '/'))
    .filter(
      (path) => metadataFolderPattern.test(path.split('/')[0] ?? '') && path.endsWith('.jsonl'),
    )
    .filter((path) => {
      // pnpm writes two lines: the headers of the answer, then the metadata.
      const text = readFileSync(join(cacheDirectory, path), 'utf8');
      const metadata = JSON.parse(text.slice(text.indexOf('\n') + 1));
      const isUnchanged = new Date(metadata.modified ?? Number.NaN).getTime() <= cutoff.getTime();
      return metadata.time === undefined && !isUnchanged;
    })
    .sort();
}
