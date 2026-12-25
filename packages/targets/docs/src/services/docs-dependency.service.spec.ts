import { DiagnosticSeverity } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { docsSitePackages } from '../constants/docs-scaffold.constant.js';
import { DocsDependencyService } from './docs-dependency.service.js';
import { DocsScaffoldFileService } from './docs-scaffold-file.service.js';

/** What the user's own `package.json` allows, against what the runtime needs (M20 task 1554). */
describe('DocsDependencyService', () => {
  const service = new DocsDependencyService();
  const starlight = docsSitePackages['@astrojs/starlight'] ?? '';

  /** A manifest that depends on every package the site needs, with some changed. */
  function manifestWith(changed: Readonly<Record<string, string | undefined>>): string {
    return JSON.stringify({ dependencies: { ...docsSitePackages, ...changed } });
  }

  it('names the install command when starlight is too old', () => {
    const findings = service.findOutdated(manifestWith({ '@astrojs/starlight': '^0.30.1' }));

    expect(findings).toEqual([
      {
        code: 'Docs/DependencyOutdated',
        severity: DiagnosticSeverity.warning,
        message: `The docs site needs newer packages than its package.json allows: @astrojs/starlight ^0.30.1 (needs ${starlight})`,
        fix: `Add in the site's folder, with the package manager it uses (npm install, pnpm add or yarn add): @astrojs/starlight@${starlight}`,
      },
    ]);
  });

  it('names every package that is missing or too old, in one finding', () => {
    const findings = service.findOutdated(
      manifestWith({ '@astrojs/starlight': undefined, astro: '6.0.0' }),
    );

    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain('@astrojs/starlight (missing) (needs');
    expect(findings[0]?.message).toContain('astro 6.0.0 (needs');
    expect(findings[0]?.fix).toBe(
      `Add in the site's folder, with the package manager it uses (npm install, pnpm add or yarn add): @astrojs/starlight@${starlight} astro@${docsSitePackages.astro ?? ''}`,
    );
  });

  it.each([
    // The minimum is 0.43.3.
    ['0.43.2', true],
    ['0.43.3', false],
    ['0.44.0', false],
    ['v0.43.3', false],
    ['~0.42.9', true],
    ['~0.43.0', false],
    ['^0.42.0', true],
    ['^0.43.0', false],
    ['^1.0.0', false],
    ['0.42.x', true],
    ['0.43.x', false],
    ['0', false],
    ['>=0.30.0', false],
  ])('judges the range %s as outdated: %s', (range, isOutdated) => {
    expect(service.findOutdated(manifestWith({ '@astrojs/starlight': range }))).toHaveLength(
      isOutdated ? 1 : 0,
    );
  });

  it.each([
    'latest',
    '*',
    'workspace:*',
    'catalog:',
    '0.30.0 || 0.43.3',
    'github:me/starlight',
    '',
  ])('does not judge the range "%s"', (range) => {
    expect(service.findOutdated(manifestWith({ '@astrojs/starlight': range }))).toEqual([]);
  });

  it('reads devDependencies too, and leaves a manifest it cannot read to the package manager', () => {
    expect(service.findOutdated(JSON.stringify({ devDependencies: docsSitePackages }))).toEqual([]);
    expect(service.findOutdated('{ not json')).toEqual([]);
    expect(service.findOutdated('[]')).toEqual([]);
  });

  it.each([5, null, {}, [], true])('leaves the range %j to the package manager', (astro) => {
    expect(
      service.findOutdated(JSON.stringify({ dependencies: { ...docsSitePackages, astro } })),
    ).toEqual([]);
  });

  it("is asked about the user's package.json, and accepts the scaffold's own", () => {
    const manifest = new DocsScaffoldFileService(service)
      .listFiles('Acme')
      .find(({ path }) => path === 'package.json');

    expect(manifest?.scaffold?.inspectKept?.(manifest.content)).toEqual([]);
    expect(
      manifest?.scaffold?.inspectKept?.(manifestWith({ astro: '1.0.0' })).map(({ code }) => code),
    ).toEqual(['Docs/DependencyOutdated']);
  });
});
