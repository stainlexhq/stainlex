import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { configSchemaUrl } from '@stainlex/config';
import { createStainlexCore, stainlexVersion } from '@stainlex/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  monitorFontLicenceFiles,
  monitorFontsWorkspacePath,
  postmanConverterWorkspacePath,
  postmanSchemasWorkspacePath,
} from '../../../../tools/lib/ship-assets.mjs';
import { findNpmCli } from '../../../../tools/lib/npm-cli.mjs';
import { runTool } from '../../../../test/support/registry-tool-runner.mts';
import { startFakeNpmRegistry } from '../../../../test/support/fake-npm-registry.mts';
import { hostedStainlessIdentifiers } from '../../../../packages/repo/src/constants/hosted-stainless-identifiers.constant.ts';
import { packCli, type IPackedCli } from '../../tools/pack-cli.mjs';
import { buildReleaseManifest } from '../../tools/release-manifest.mjs';
import {
  checkTarball,
  cliTarballBudgetBytes,
  findHostedNames,
  findMissingFontLicences,
  findSecrets,
  readTarball,
  type ITarballEntry,
} from '../../tools/tarball-checks.mjs';

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/** Where the specs pack: inside `apps/cli/release/`, git-ignored, beside the bundle spec's builds. */
const releaseDirectory = fileURLToPath(new URL('../../release/', import.meta.url));

/** npm pack's name for a scoped package: the scope's `@` dropped and its `/` turned into `-`. */
const tarballName = `stainlex-cli-${stainlexVersion}.tgz`;

/**
 * Runs npm with only the variables every child needs, and a user config that is an empty file, so no
 * token or registry setting of the machine's own npm can reach the run.
 *
 * @param cwd - where npm runs.
 * @param args - npm's arguments.
 * @returns npm's combined output; npm exited 0.
 */
async function runIsolatedNpm(cwd: string, args: readonly string[]): Promise<string> {
  const npmScratch = mkdtempSync(join(tmpdir(), 'stainlex-pack-npm-'));
  try {
    const userConfig = join(npmScratch, 'npmrc');
    writeFileSync(userConfig, '');
    const outcome = await runTool(process.execPath, [findNpmCli(), ...args], {
      cwd,
      environment: {
        npm_config_userconfig: userConfig,
        npm_config_cache: join(npmScratch, 'cache'),
      },
      isIsolated: true,
    });
    return outcome.output;
  } finally {
    rmSync(npmScratch, { recursive: true, force: true });
  }
}

/** A secret value and the kind the check must name for it. */
interface IPlantedValue {
  readonly value: string;
  readonly kind: string;
}

/** One planted secret: its value, its kind and the file it is written to. */
interface IPlantedSecret extends IPlantedValue {
  readonly file: string;
}

/**
 * Plants one value per prefix, each built from the prefix and a body.
 *
 * @param prefixes - the token prefixes.
 * @param toValue - builds the value from a prefix.
 * @param kind - the kind the check must name.
 * @returns one planted value per prefix.
 */
function plantEach(
  prefixes: readonly string[],
  toValue: (prefix: string) => string,
  kind: string,
): readonly IPlantedValue[] {
  return prefixes.map((prefix) => ({ value: toValue(prefix), kind }));
}

/**
 * The planted secrets, one file each, so every pattern and every prefix it accepts has a case that
 * must fail. The values are joined at run time, so this spec's own source never holds a
 * secret-shaped string.
 *
 * @returns the planted secrets.
 */
function buildPlantedSecrets(): readonly IPlantedSecret[] {
  const filler = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
  const uuid = ['0123abcd', '4567', '89ab', 'cdef', '0123456789ab'].join('-');
  const pemHeader = ['-----BEGIN', 'RSA PRIVATE KEY-----'].join(' ');
  const values: readonly IPlantedValue[] = [
    { value: ['npm', filler].join('_'), kind: 'npm token' },
    {
      value: `//registry.npmjs.org/:${['_auth', 'Token'].join('')}=${uuid}`,
      kind: 'npm auth token line',
    },
    ...plantEach(
      ['ghp', 'gho', 'ghu', 'ghs', 'ghr'],
      (prefix) => [prefix, filler].join('_'),
      'GitHub token',
    ),
    {
      value: ['github', 'pat', filler.repeat(3).slice(0, 82)].join('_'),
      kind: 'GitHub fine-grained token',
    },
    ...plantEach(['AKIA', 'ASIA'], (prefix) => `${prefix}ABCDEFGHIJKLMNOP`, 'AWS access key id'),
    ...plantEach(
      ['xoxa', 'xoxb', 'xoxe', 'xoxp', 'xoxr'],
      (prefix) => [prefix, '1234567890', 'abcdefghij'].join('-'),
      'Slack token',
    ),
    { value: ['xapp', '1', 'A0123456789', 'abcdef'].join('-'), kind: 'Slack app token' },
    {
      value: ['https://hooks.slack.com', 'services', 'T0000', 'B0000', 'XXXX'].join('/'),
      kind: 'Slack webhook URL',
    },
    {
      value: `${pemHeader}
${filler.repeat(2)}
`,
      kind: 'PEM private key',
    },
    {
      // The key as a JSON string holds it: escaped `\n`s, not line breaks, between the header and the body.
      value: `{"privateKey": "${pemHeader}\\n${filler.repeat(2)}\\n"}`,
      kind: 'PEM private key',
    },
  ];
  return values.map((planted, index) => ({ ...planted, file: `leak-${index}.txt` }));
}

/**
 * The near misses bundled code holds, which must not match: an npm config variable, an `.npmrc`
 * template, a PEM header with no key material and too-short token prefixes.
 */
const nearMisses = [
  'process.env.npm_config_cache',
  `//registry.npmjs.org/:${['_auth', 'Token'].join('')}=\${NODE_AUTH_TOKEN}`,
  `const header = '${['-----BEGIN', 'PRIVATE KEY-----'].join(' ')}\\n' + body;`,
  ['ghs', 'short'].join('_'),
  ['xoxb', 'x'].join('-'),
].join('\n');

/**
 * Packs a package with one file per planted secret and one file of near misses.
 *
 * @param directory - an empty scratch directory.
 * @param planted - the planted secrets.
 * @returns the packed fixture tarball's path.
 */
async function packPlantedSecretFixture(
  directory: string,
  planted: readonly IPlantedSecret[],
): Promise<string> {
  writeFileSync(
    join(directory, 'package.json'),
    JSON.stringify({ name: 'planted-secret', version: '1.0.0' }),
  );
  for (const { file, value } of planted) {
    writeFileSync(join(directory, file), `${value}\n`);
  }
  writeFileSync(join(directory, 'near-misses.js'), `${nearMisses}\n`);
  await runIsolatedNpm(directory, ['pack', '--ignore-scripts', '--pack-destination', directory]);
  return join(directory, 'planted-secret-1.0.0.tgz');
}

describe('pack-cli', () => {
  let packageDirectory: string;
  let packed: IPackedCli;
  let entries: readonly ITarballEntry[];
  let paths: readonly string[];

  beforeAll(async () => {
    mkdirSync(releaseDirectory, { recursive: true });
    packageDirectory = mkdtempSync(join(releaseDirectory, '.spec-'));
    packed = await packCli(packageDirectory);
    entries = readTarball(packed.tarballPath);
    paths = entries.map((entry) => entry.path);
  }, 180_000);

  afterAll(() => {
    rmSync(packageDirectory, { recursive: true, force: true });
  });

  it('packs one tarball under the size budget', () => {
    const tarballs = readdirSync(packageDirectory).filter((name) => name.endsWith('.tgz'));

    expect(tarballs).toEqual([tarballName]);
    expect(packed.tarballPath).toBe(join(packageDirectory, tarballName));
    expect(packed.packageDirectory).toBe(packageDirectory);
    expect(packed.sizeBytes).toBe(statSync(packed.tarballPath).size);
    expect(packed.sizeBytes).toBeLessThanOrEqual(cliTarballBudgetBytes);
    expect(packed.integrity).toMatch(/^sha512-[A-Za-z0-9+/]+=*$/);
    expect(checkTarball(packed.tarballPath)).toEqual([]);
  });

  it('packs no src, spec, cache or fixture-build file', () => {
    const stray = paths.filter(
      (path) =>
        path.startsWith('package/src/') ||
        basename(path).includes('.spec.') ||
        basename(path).startsWith('.env') ||
        path.split('/').some((segment) => segment === '.cache' || segment === '.fixtures'),
    );

    expect(stray).toEqual([]);
    expect(paths).toContain('package/dist/stainlex.mjs');
    expect(paths).toContain('package/dist/tree/prism/prism.cjs');
    expect(
      paths.some((path) => path.startsWith('package/dist/tree/packages/conformance/fixtures/')),
    ).toBe(true);
    expect(paths.filter((path) => !path.startsWith('package/dist/')).sort()).toEqual([
      'package/LICENSE',
      'package/LICENSE-EXCEPTION',
      'package/README.md',
      'package/npm-shrinkwrap.json',
      'package/package.json',
      'package/schema/stainlex.json',
    ]);
  });

  it('ships the schema the CLI prints', () => {
    const { configSchema } = createStainlexCore({
      clock: { now: () => new Date() },
      random: { nextFloat: () => Math.random() },
    });
    const printedSchema = `${JSON.stringify(configSchema, null, 2)}\n`;
    const shipped = entries.find((entry) => entry.path === 'package/schema/stainlex.json');

    expect(shipped?.content.toString('utf8')).toBe(printedSchema);
    expect(configSchema.$id).toBe(configSchemaUrl);
  });

  it('ships the pinned Postman converter manifest and lock', () => {
    const converterDirectory = `package/dist/tree/${postmanConverterWorkspacePath}`;

    expect(paths.filter((path) => path.startsWith(`${converterDirectory}/`)).sort()).toEqual([
      `${converterDirectory}/package-lock.json`,
      `${converterDirectory}/package.json`,
    ]);
  });

  it('ships the vendored Postman collection schema and its NOTICE', () => {
    const schemasDirectory = `package/dist/tree/${postmanSchemasWorkspacePath}`;

    expect(paths.filter((path) => path.startsWith(`${schemasDirectory}/`)).sort()).toEqual([
      `${schemasDirectory}/NOTICE`,
      `${schemasDirectory}/postman-collection-v2.1.json`,
    ]);
  });

  it('ships the OFL texts and NOTICE of the embedded fonts', () => {
    const fontsDirectory = `package/dist/tree/${monitorFontsWorkspacePath}`;

    expect(paths.filter((path) => path.startsWith(`${fontsDirectory}/`)).sort()).toEqual(
      monitorFontLicenceFiles.map((file) => `${fontsDirectory}/${file}`),
    );
    expect(findMissingFontLicences(entries)).toEqual([]);
    expect(
      findMissingFontLicences(entries.filter((entry) => !entry.path.endsWith('/NOTICE'))),
    ).toEqual(expect.arrayContaining([`${fontsDirectory}/NOTICE: missing font licence`]));
  });

  it('finds no secret pattern in the tarball', () => {
    expect(findSecrets(entries)).toEqual([]);
  });

  it('finds hosted-Stainless names only where the detection constant puts them', () => {
    const chunks = entries.filter((entry) => /^package\/dist\/[^/]+\.mjs$/.test(entry.path));
    const bundleText = chunks
      .map((entry) => entry.content.toString('utf8'))
      .join('\n')
      .toLowerCase();

    expect(findHostedNames(entries)).toEqual([]);
    // The detection constant is inlined, so the bundle's allowance is in use, not vacuous.
    for (const identifier of hostedStainlessIdentifiers) {
      expect(bundleText, identifier).toContain(identifier);
    }
    // The chunks share one allowance: a second copy of the names in another chunk is a problem.
    const holder = chunks.find((entry) => findHostedNames([{ ...entry, path: 'x' }]).length > 0);
    const copy = { path: 'package/dist/copy.mjs', content: holder?.content ?? Buffer.alloc(0) };
    expect(findHostedNames([...entries, copy])).not.toEqual([]);
  });

  it('packs npm-shrinkwrap.json', () => {
    const manifest = buildReleaseManifest(repositoryRoot);
    const readJson = (path: string): string =>
      entries.find((entry) => entry.path === path)?.content.toString('utf8') ?? '';

    expect(readJson('package/npm-shrinkwrap.json')).toBe(
      `${JSON.stringify(manifest.shrinkwrap, null, 2)}\n`,
    );
    expect(readJson('package/package.json')).toBe(
      `${JSON.stringify(manifest.packageJson, null, 2)}\n`,
    );
  });

  it('passes npm publish --dry-run against the fake registry', async () => {
    const registry = await startFakeNpmRegistry();
    try {
      const output = await runIsolatedNpm(packageDirectory, [
        'publish',
        packed.tarballPath,
        '--dry-run',
        '--access',
        'public',
        '--registry',
        `${registry.origin}/`,
      ]);

      expect(output).toContain(`@stainlex/cli@${stainlexVersion}`);
      expect(registry.requests.filter((request) => request.method === 'PUT')).toEqual([]);
    } finally {
      await registry.stop();
    }
  }, 120_000);

  it('fails on a planted secret', async () => {
    const fixtureDirectory = mkdtempSync(join(tmpdir(), 'stainlex-planted-secret-'));
    try {
      const planted = buildPlantedSecrets();
      const fixture = await packPlantedSecretFixture(fixtureDirectory, planted);
      const secrets = findSecrets(readTarball(fixture));

      expect([...secrets].sort()).toEqual(
        planted.map(({ file, kind }) => `package/${file}: ${kind}`).sort(),
      );
      expect(checkTarball(fixture)).toEqual(expect.arrayContaining([...secrets]));
    } finally {
      rmSync(fixtureDirectory, { recursive: true, force: true });
    }
  }, 120_000);
});
