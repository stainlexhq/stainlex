import { DiagnosticSeverity, type IKeptScaffoldFinding } from '@stainlex/writer-kit';

import { docsSitePackages } from '../constants/docs-scaffold.constant.js';
import type { IPackageDependencies, PackageRange } from '../interfaces/i-package-dependencies.js';

/** A range this service judges: an optional operator, then one to three numbers, `x` or `*` for the rest. */
const simpleRangePattern = /^(\^|~|>=)?\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:\.[x*])*(-[\w.]+)?$/;

/**
 * Checks that the user's own `package.json` allows the packages the docs runtime needs (M20 task 1554).
 *
 * @remarks
 * stainlex writes that file once, so after an upgrade it can ask for packages the new runtime does not
 * work with. Only a plain version, `^`, `~`, `>=` or an `x` range is judged: a tag, a URL, `||` or a
 * workspace protocol may well be right, and a wrong warning is worse than none. The site's own build
 * still refuses a Starlight that is too old.
 */
export class DocsDependencyService {
  /**
   * Finds the packages that are missing, or that the manifest allows only in too old a version.
   *
   * @param manifestText - the user's `package.json`.
   * @returns one `Docs/DependencyOutdated` Warning with the packages to add, or none. A manifest that
   *   cannot be read gives none: the package manager reports that better.
   */
  findOutdated(manifestText: string): readonly IKeptScaffoldFinding[] {
    const manifest = this.parseManifest(manifestText);
    if (manifest === null) {
      return [];
    }
    const ranges = { ...manifest.devDependencies, ...manifest.dependencies };
    const outdated = Object.entries(docsSitePackages).filter(([name, minimum]) => {
      const range = ranges[name];
      return range === undefined || this.allowsOnlyOlder(range, minimum);
    });
    if (outdated.length === 0) {
      return [];
    }
    const problems = outdated.map(
      ([name, minimum]) => `${name} ${this.describeRange(ranges[name])} (needs ${minimum})`,
    );
    const packages = outdated.map(([name, minimum]) => `${name}@${minimum}`);
    return [
      {
        code: 'Docs/DependencyOutdated',
        severity: DiagnosticSeverity.warning,
        message: `The docs site needs newer packages than its package.json allows: ${problems.join(', ')}`,
        fix: `Add in the site's folder, with the package manager it uses (npm install, pnpm add or yarn add): ${packages.join(' ')}`,
      },
    ];
  }

  private describeRange(range: PackageRange | undefined): string {
    return typeof range === 'string' ? range : '(missing)';
  }

  /** Tells whether every version a range allows is older than the minimum; `false` when unsure. */
  private allowsOnlyOlder(range: PackageRange, minimum: string): boolean {
    if (typeof range !== 'string') {
      return false;
    }
    const match = simpleRangePattern.exec(range.trim());
    if (match === null || match[1] === '>=') {
      return false;
    }
    const [, operator, major = '0', minor, patch] = match;
    const parts = [major, minor, patch].filter((part) => part !== undefined).map(Number);
    return this.compareLeading(parts.slice(0, this.countFixedParts(operator, parts)), minimum) < 0;
  }

  /** Counts the leading numbers every allowed version shares: all of them for a plain full version. */
  private countFixedParts(operator: string | undefined, parts: readonly number[]): number {
    if (operator === '~') {
      return Math.min(parts.length, 2);
    }
    if (operator === '^') {
      // `^0.43.1` allows only 0.43, as npm reads it.
      return parts[0] === 0 ? Math.min(parts.length, 2) : 1;
    }
    return parts.length;
  }

  /** Compares a version's leading numbers with the same numbers of the minimum. */
  private compareLeading(parts: readonly number[], minimum: string): number {
    const minimumParts = minimum.split('.').map(Number);
    return (
      parts
        .map((part, index) => part - (minimumParts[index] ?? 0))
        .find((difference) => difference !== 0) ?? 0
    );
  }

  /** Parses a manifest; `null` when it is not a JSON object. */
  private parseManifest(text: string): IPackageDependencies | null {
    try {
      const manifest: unknown = JSON.parse(text);
      const isObject =
        typeof manifest === 'object' && manifest !== null && !Array.isArray(manifest);
      return isObject ? manifest : null;
    } catch {
      return null;
    }
  }
}
