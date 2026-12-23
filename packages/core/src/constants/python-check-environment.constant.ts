import { join } from 'node:path';

import { pythonCheckUnneededPackages } from '@stainlex/target-python';
import { ToolchainKind } from '@stainlex/writer-kit';

import type { ICheckEnvironmentListener } from '../interfaces/i-check-environment-listener.js';

/**
 * The folder, under the stainlex cache directory, holding one Python check environment per hash of an
 * SDK's `pyproject.toml` and lock (design 3 §9.2; names page: the user cache dir, not the project).
 */
export const pythonCheckCacheFolder = 'python-check';

/** The folder, under the stainlex cache directory, holding one pinned pyright install per version. */
export const pyrightCacheFolder = 'pyright';

/** The npm package of the pinned pyright (stack decisions v3, S10). */
export const pyrightPackageName = 'pyright';

/** The pinned pyright's entry point inside its install directory: the npm package's Node script. */
export const pyrightEntryPath = join('node_modules', 'pyright', 'index.js');

/** The virtual environment's folder inside a check environment's folder. */
export const checkVenvFolder = 'venv';

/** The venv's Python, by platform. */
export const checkVenvPythonPath =
  process.platform === 'win32' ? join('Scripts', 'python.exe') : join('bin', 'python');

/** The file written last into a check environment's folder, once everything is installed. */
export const checkEnvironmentMarkerName = 'ready';

/**
 * The lock file in a check environment's folder: held from relinking the SDK until its checks end, so
 * two builds of the same SDK never check each other's code (ruling on task 1350, Q4).
 */
export const checkEnvironmentLockName = 'check.lock';

/**
 * The `.pth` file that links the checked SDK's `src` into the venv, as hatchling's editable install
 * does (`hatchling/builders/wheel.py:541-552`); one, so each build replaces the last link.
 */
export const checkedSdkLinkName = '_stainlex_checked_sdk.pth';

/** How often a build waiting for another's lock looks again. */
export const checkEnvironmentLockPollMs = 500;

/**
 * How old a lock may be before it is taken as left by a build that died, when its holder cannot be checked (another
 * machine shares the cache directory, or the lock cannot be read): well past one install and the three check commands
 * at their time limit each. A lock whose holder ran on this machine is stale as soon as its process is gone.
 */
export const checkEnvironmentStaleLockMs = 60 * 60 * 1000;

/**
 * How far apart two start times of one process may be: a lock records the owner's own (wall clock minus uptime) and a
 * waiter reads the operating system's (`/proc` ticks, `ps`, PowerShell), which differ by up to about a second. A PID
 * reused by a new process differs by far more.
 */
export const checkEnvironmentStartTimeToleranceMs = 2000;

/**
 * How long a waiter trusts one read of a holder's start time: the read costs a process spawn on macOS and Windows, and
 * a PID reused after the read is noticed at the next one.
 */
export const checkEnvironmentStartTimeCacheMs = 60 * 1000;

/**
 * The prefix of a takeover file: created exclusively, holding its owner, by the one waiter that replaces a stale lock.
 * Its full name ends in a hash of what it takes over (the stale lock, or a dead takeover owner before it), so a dead
 * owner's file is never deleted while other waiters may still read it: the next waiter takes the next name instead.
 */
export const checkEnvironmentTakeoverName = 'check.lock.takeover';

/** The most characters kept of an install command's output, for the diagnostic's excerpt. */
export const checkEnvironmentOutputLimitChars = 4000;

/**
 * The toolchains a check environment provides: a command on one of them runs on the environment's
 * Python or pinned pyright, never on one found on `PATH`.
 */
export const checkEnvironmentToolchains: readonly ToolchainKind[] = [
  ToolchainKind.python,
  ToolchainKind.pyright,
];

/**
 * The SDK's pinned Python (`3.9.18`), whose minor the venv is created on, as the SDK's own `rye sync`
 * or `uv sync` creates it: mypy and pyright then check the code paths of the lowest supported Python.
 */
export const pythonVersionFileName = '.python-version';

/** The SDK's dev lock, whose pins the check environment installs (task 1353). */
export const devLockFileName = 'requirements-dev.lock';

/** The lock's packages the check environment installs, written into the environment's folder. */
export const checkRequirementsFileName = 'requirements-check.txt';

/** The SDK files whose bytes key a check environment, in hashing order; a missing one is skipped. */
export const checkEnvironmentKeyFiles: readonly string[] = [
  'pyproject.toml',
  devLockFileName,
  pythonVersionFileName,
];

/** How many hex characters of the SHA-256 name an environment's folder: short for Windows paths. */
export const checkEnvironmentKeyLength = 16;

/** The extra the SDK's dependencies are installed with, which clears B5 (design 3 §9.4). */
export const checkEnvironmentExtra = 'aiohttp';

/**
 * The install recipe a check environment was built with, hashed into its key beside the SDK's files (fix round 1,
 * M-2): the recipe's version, raised whenever the install steps change, the packages left out of the lock and the
 * extra installed. A changed recipe builds a new environment instead of reusing one installed the old way.
 */
export const checkEnvironmentRecipe = JSON.stringify({
  version: 2,
  unneededPackages: pythonCheckUnneededPackages,
  extra: checkEnvironmentExtra,
});

/**
 * The folder, under the stainlex cache directory, holding one Python conformance environment per hash of
 * a runtime leg and an SDK's `pyproject.toml`, used outside a stainlex source checkout (M18 task 1355,
 * ruling Q1).
 */
export const pythonConformanceCacheFolder = 'python-conformance';

/**
 * The `.pth` file in a conformance fixture's own venv that puts the cached environment's packages and the
 * fixture SDK's `src` on its path: the environment through `site.addsitedir`, so its own `.pth` files are
 * read too, the SDK as hatchling's editable install links it (`checkedSdkLinkName`).
 */
export const conformanceLinkName = '_stainlex_conformance.pth';

/**
 * The install recipe a conformance environment was built with, hashed into its key beside the runtime leg
 * and the SDK's `pyproject.toml`: raised whenever the install steps change.
 */
export const conformanceEnvironmentRecipe = JSON.stringify({ version: 2 });

/**
 * The lock's pins a conformance environment is installed under, as uv constraints, written into the environment's
 * folder (fix round 1).
 */
export const conformanceConstraintsFileName = 'constraints-conformance.txt';

/** What `offline` adds to a cold-cache reason. */
export const checkEnvironmentOfflineHint =
  'and --offline installs nothing; build once without --offline to install it';

/** The reason the build summary gives for a check environment that could not be installed. */
export const checkEnvironmentInstallFailedReason = 'its check environment could not be installed';

/** The listener of a run with no front end to tell: it hears a wait and says nothing. */
export const silentCheckEnvironmentListener: ICheckEnvironmentListener = {
  onWaitingForLock: () => undefined,
};
