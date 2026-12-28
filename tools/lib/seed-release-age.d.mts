/** Environment variables by name. */
type Environment = Readonly<Record<string, string | undefined>>;

/** The file that records the cutoff, in the metadata cache directory. */
export declare const cutoffMarkerName: string;

/** Keeps the packages' own install scripts from running, for npm and pnpm. */
export declare const installScriptsOff: Readonly<Record<string, string>>;

/** Reads the cutoff a cache was seeded with; `null` when no seed recorded one. */
export declare function readSeedCutoff(cacheDirectory: string): Date | null;

/** The variables of an offline install that resolves versions: the seed's cutoff, and no package without a date. */
export declare function resolveReleaseAgeEnvironment(
  environment: Environment,
  now: Date,
): Record<string, string>;

/** The variables of an online seed that resolves versions. The first seed of a cache records the cutoff. */
export declare function openSeed(environment: Environment, now: Date): Record<string, string>;

/** The variable that gives installs frozen to a lockfile a cache directory of their own. */
export declare function resolveFrozenCacheEnvironment(
  environment: Environment,
): Record<string, string>;

/** Lists the cached metadata files of packages that the release-age rule cannot date. */
export declare function listUndatedMetadata(cacheDirectory: string, cutoff: Date): string[];
