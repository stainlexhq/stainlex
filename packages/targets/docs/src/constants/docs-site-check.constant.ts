import { docsOwnedPath } from './docs-target.constant.js';

/** The folder `astro build` writes to, unless the user's config names another. */
export const docsBuiltSitePath = 'dist';

/** The runtime's own check of the built site and of the HTTP samples. */
export const docsVerifyScriptPath = `${docsOwnedPath}verify.mjs`;

/** Every step runs with Astro's usage data off (P8). */
export const docsCheckEnvironment: Readonly<Record<string, string>> = {
  ASTRO_TELEMETRY_DISABLED: '1',
};

/** An address nothing answers, so that a request through it fails at once. */
const deadProxy = 'http://127.0.0.1:9';

/** The hosts a build may still reach under `--offline`: this machine. */
const localHosts = 'localhost,127.0.0.1,::1';

/**
 * What every step gets under `--offline`, on top of the package manager's own flag. The package managers
 * read the first ones, so none fetches a package or another version of itself. The proxy stops what the
 * site's own config and pages ask for with Node's `fetch` or `http`. Even with `--offline`, pnpm 11 asks the
 * registry how old each package of the lockfile is when its metadata cache does not know: with its usual
 * retries it would do so for eight minutes before it gives up, so it gets none. With no release age to hold a
 * package to, it does not ask at all; offline it fetches nothing new, so the rule would guard nothing here.
 */
export const docsOfflineEnvironment: Readonly<Record<string, string>> = {
  npm_config_offline: 'true',
  pnpm_config_offline: 'true',
  pnpm_config_fetch_retries: '0',
  pnpm_config_minimum_release_age: '0',
  YARN_ENABLE_NETWORK: '0',
  COREPACK_ENABLE_NETWORK: '0',
  NODE_USE_ENV_PROXY: '1',
  HTTP_PROXY: deadProxy,
  http_proxy: deadProxy,
  HTTPS_PROXY: deadProxy,
  https_proxy: deadProxy,
  NO_PROXY: localHosts,
  no_proxy: localHosts,
};

/** How many of the first lines of a failed step's output a finding shows: npm names the problem there. */
export const docsOutputHeadLines = 8;

/** How many of its last lines a finding shows: Astro and Yarn name the problem there. */
export const docsOutputTailLines = 20;

/** How many missing pages or bad samples a finding names; the rest are counted. */
export const docsListedProblems = 10;

/** What the check looked at, as the end of the target's line in the build summary. */
export const docsCheckedSummaries = {
  /** The site was installed, built and verified. */
  site: 'the site was built and checked',
  /** The site was built to a folder of the user's own choice. */
  siteElsewhere: 'the site was built, but its pages were not checked',
  /** Under `--skip-tests`. */
  samplesOnly: 'the site was not built; only its HTTP samples were checked',
} as const;
