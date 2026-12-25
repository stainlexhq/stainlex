import { compareOrdinal } from '@stainlex/sdk-model';
import {
  goModuleRequirements,
  goModuleSums,
  type IGoModuleRequirement,
  type IGoModuleSum,
} from '@stainlex/target-go/naming';

import type { ICliGoSumLine } from '../interfaces/i-cli-go-sum-line.js';
import { cliModuleRequirements } from './cli-module-requirements.constant.js';
import { cliModuleSums } from './cli-module-sums.constant.js';

/** What `go.sum` writes after the version of a module's `go.mod` line. */
const goModSuffix = '/go.mod';

/** The parts of a semantic version: its three numbers, then what follows a `-` or a `+`. */
const versionPattern = /^v(\d+)\.(\d+)\.(\d+)(.*)$/u;

/**
 * The third-party modules a CLI's `go.mod` requires: its own (`cliModuleRequirements`), then what only
 * the Go SDK it wraps requires, which Go wants listed as indirect.
 */
export const allCliRequirements: readonly IGoModuleRequirement[] = [
  ...cliModuleRequirements,
  ...goModuleRequirements
    .filter(({ path }) => cliModuleRequirements.every((requirement) => requirement.path !== path))
    .map((requirement) => ({ ...requirement, isIndirect: true })),
];

/** The three numbers of a version. */
const toNumbers = (version: string): number[] =>
  versionPattern.exec(version)?.slice(1, 4).map(Number) ?? [];

/** What follows a version's numbers: `-0.2025…-23b8fd6302d7`, or an empty text. */
const toSuffix = (version: string): string => versionPattern.exec(version)?.[4] ?? '';

/** The first difference found that is not 0, or 0. */
const firstDifference = (differences: readonly number[]): number =>
  differences.find((difference) => difference !== 0) ?? 0;

/** Compares two versions as Go orders them; a release comes after its pre-releases. */
const compareVersions = (first: string, second: string): number => {
  const secondNumbers = toNumbers(second);
  const [firstSuffix, secondSuffix] = [toSuffix(first), toSuffix(second)];
  return firstDifference([
    ...toNumbers(first).map((number, index) => number - (secondNumbers[index] ?? 0)),
    Number(firstSuffix === '') - Number(secondSuffix === ''),
    compareOrdinal(firstSuffix, secondSuffix),
  ]);
};

/** Compares two lines as `go mod tidy` orders them: by path, by version, the `go.mod` line last. */
const compareLines = (first: ICliGoSumLine, second: ICliGoSumLine): number =>
  firstDifference([
    compareOrdinal(first.path, second.path),
    compareVersions(
      first.version.replace(goModSuffix, ''),
      second.version.replace(goModSuffix, ''),
    ),
    compareOrdinal(first.version, second.version),
  ]);

/**
 * The Go SDK's third-party sums, less the source of a version that a higher one the CLI requires replaces: Go
 * reads only its `go.mod`.
 */
const sdkModuleSums: readonly IGoModuleSum[] = goModuleSums.map((sum) => {
  const isBuilt = allCliRequirements.some(
    ({ path, version }) => path === sum.path && version === sum.version,
  );
  return isBuilt ? sum : { ...sum, sourceHash: null };
});

/** The lines of the third-party modules, the CLI's and the Go SDK's. */
const listModuleLines = (): ICliGoSumLine[] =>
  [...cliModuleSums, ...sdkModuleSums].flatMap(({ goModHash, path, sourceHash, version }) => [
    ...(sourceHash === null ? [] : [{ path, version, hash: sourceHash }]),
    { path, version: `${version}${goModSuffix}`, hash: goModHash },
  ]);

/**
 * Lists the lines of a CLI's `go.sum`.
 *
 * @param sdkLines - the Go SDK's own lines, as `go.sum` writes them; none before its release (design §4.4).
 * @returns the lines, in `go mod tidy`'s order.
 */
export const listCliGoSumLines = (sdkLines: readonly string[]): string[] => {
  const releaseLines = sdkLines.map((line): ICliGoSumLine => {
    const [path = '', version = '', hash = ''] = line.trim().split(/\s+/u);
    return { path, version, hash };
  });
  const lines = [...listModuleLines(), ...releaseLines].sort(compareLines);
  return [...new Set(lines.map(({ hash, path, version }) => `${path} ${version} ${hash}`))];
};
