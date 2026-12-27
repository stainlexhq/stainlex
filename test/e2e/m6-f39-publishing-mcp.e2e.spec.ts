import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startFakeNpmRegistry } from '../support/fake-npm-registry.mts';
import type { IFakeNpmRegistry } from '../support/interfaces/i-registry-fakes.js';
import { resolveSuiteScratchRoot, testTimeoutMs } from './e2e-support.js';
import type { IMcpRelease } from './interfaces/i-mcp-release.js';
import {
  oidcLogin,
  publishMcpRelease,
  seedPackage,
  stageMcpRelease,
} from './m6-f39-publishing-mcp-support.js';

/**
 * Where `bin/publish-npm` publishes an MCP server, and who may see it there (F39, R94): the generated script, the
 * generated `stage-package.cjs` and the real npm, which reads its registry from the `.npmrc` files as it does for a user.
 * No `--registry` is forced on it. `home` stands for npmjs, the default of npm's user config, and `corp` for a company's
 * registry. A proxy that answers nothing catches a request to any other host.
 */
describe('bin/publish-npm for an SDK with an MCP server, against two registries (F39, R94)', () => {
  const scratchRoot = resolveSuiteScratchRoot('m6-f39-publishing-mcp');
  /** A token of the company's registry, which only the SDK's root `.npmrc` holds. */
  const corpToken = 'corp_SENTINEL_0123456789';
  let home: IFakeNpmRegistry;
  let corp: IFakeNpmRegistry;
  let releaseCount = 0;

  beforeAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
    mkdirSync(scratchRoot, { recursive: true });
  });

  beforeEach(async () => {
    home = await startFakeNpmRegistry();
    corp = await startFakeNpmRegistry({ isPrivatePackageTaken: true });
  });

  afterEach(async () => {
    await Promise.all([home.stop(), corp.stop()]);
  });

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  /** Stages version 1.1.0 of an SDK and its server. */
  const stage = (release: Partial<IMcpRelease>): string => {
    releaseCount += 1;
    return stageMcpRelease(join(scratchRoot, String(releaseCount)), {
      sdkName: '@acme/sdk',
      serverName: '@acme/sdk-mcp',
      npmrc: '',
      ...release,
    });
  };

  /** Publishes what was staged, and says how the script ended. */
  const publish = (releasePath: string, login?: string): ReturnType<typeof publishMcpRelease> =>
    publishMcpRelease(releasePath, home.origin, login);

  /** The lines of an `.npmrc` that name the company's registry, with its token. */
  const corpNpmrc = (key: string): string =>
    `${key}=${corp.origin}/\n${corp.origin.replace('http:', '')}/:_authToken=${corpToken}\n`;

  /** Lists the versions a registry has of a package. */
  const versionsOf = (registry: IFakeNpmRegistry, name: string): string[] =>
    Object.keys(registry.readPackument(name)?.versions ?? {});

  /** Whether a registry was sent a publish. */
  const hasPublish = (registry: IFakeNpmRegistry): boolean =>
    registry.requests.some(({ method }) => method === 'PUT');

  describe('the registry (C-1)', () => {
    it.each([
      ['registry', '@acme/sdk-mcp'],
      ['registry', 'acme-mcp'],
      ['@acme:registry', '@acme/sdk-mcp'],
      ['@acme:registry', 'acme-mcp'],
    ])(
      'is that of the SDK when only its root .npmrc names it, as %s, for the server %s',
      async (key, serverName) => {
        const releasePath = stage({ serverName, npmrc: corpNpmrc(key) });
        const { exitCode, output } = await publish(releasePath);

        expect(exitCode, output).toBe(0);
        expect(versionsOf(corp, '@acme/sdk')).toEqual(['1.1.0']);
        expect(versionsOf(corp, serverName)).toEqual(['1.1.0']);
        expect(hasPublish(home)).toBe(false);
        expect(output).not.toContain(corpToken);

        // The token's file is nowhere but in the SDK's root, and in no tarball.
        expect(existsSync(join(releasePath, 'packages/mcp-server/publish/.npmrc'))).toBe(false);
        for (const name of ['@acme/sdk', serverName]) {
          const address = corp.readPackument(name)?.versions['1.1.0']?.dist?.tarball ?? '';
          const tar = gunzipSync(Buffer.from(await (await fetch(address)).arrayBuffer()));
          expect(tar.includes('package/package.json')).toBe(true);
          expect(tar.includes('.npmrc')).toBe(false);
          expect(tar.includes(corpToken)).toBe(false);
        }
      },
      testTimeoutMs,
    );

    it.each([
      ['registry', '@acme/sdk-mcp'],
      ['registry', 'acme-mcp'],
      ['@acme:registry', 'acme-mcp'],
    ])(
      'is that of the SDK when %s names it without a slash at the end, for the server %s (N-2)',
      async (key, serverName) => {
        const npmrc = corpNpmrc(key).replace(`${corp.origin}/\n`, `${corp.origin}\n`);
        const { exitCode, output } = await publish(stage({ serverName, npmrc }));

        expect(exitCode, output).toBe(0);
        expect(versionsOf(corp, serverName), output).toEqual(['1.1.0']);
        expect(hasPublish(home)).toBe(false);
      },
      testTimeoutMs,
    );

    it(
      "is asked what it has when only the SDK's publishConfig names it, so a server that failed once is published (N-3)",
      async () => {
        const releasePath = stage({
          sdkPublishConfig: { registry: `${corp.origin}/`, access: 'public' },
          npmrc: corpNpmrc('unused'),
        });
        corp.failNext('PUT', '@acme/sdk-mcp', 503);
        const failed = await publish(releasePath);
        expect(failed.exitCode).toBe(1);
        expect(versionsOf(corp, '@acme/sdk')).toEqual(['1.1.0']);
        expect(versionsOf(corp, '@acme/sdk-mcp')).toEqual([]);

        const second = await publish(releasePath);
        expect(second.exitCode, second.output).toBe(0);
        expect(second.output).toContain('@acme/sdk@1.1.0 is already on the registry');
        expect(versionsOf(corp, '@acme/sdk-mcp')).toEqual(['1.1.0']);
        expect(hasPublish(home)).toBe(false);
      },
      testTimeoutMs,
    );

    it(
      "is that of the SDK's publishConfig, also for a server without the scope it names",
      async () => {
        const releasePath = stage({
          serverName: 'acme-mcp',
          sdkPublishConfig: { '@acme:registry': `${corp.origin}/`, access: 'public' },
          npmrc: corpNpmrc('unused'),
        });
        const { exitCode, output } = await publish(releasePath);

        expect(exitCode, output).toBe(0);
        expect(versionsOf(corp, 'acme-mcp')).toEqual(['1.1.0']);
        expect(hasPublish(home)).toBe(false);
      },
      testTimeoutMs,
    );

    it(
      'leaves the server out when its own package.json names another one, and publishes the SDK',
      async () => {
        const releasePath = stage({
          npmrc: corpNpmrc('registry'),
          serverPublishConfig: { registry: `${home.origin}/` },
        });
        const { exitCode, output } = await publish(releasePath);

        expect(exitCode, output).toBe(0);
        expect(versionsOf(corp, '@acme/sdk')).toEqual(['1.1.0']);
        expect(versionsOf(corp, '@acme/sdk-mcp')).toEqual([]);
        expect(hasPublish(home)).toBe(false);
        expect(output).toContain('@acme/sdk-mcp is not published');
      },
      testTimeoutMs,
    );
  });

  describe('who may see a new server', () => {
    /** Gives a registry version 1.0.0 of the SDK, private. */
    const seedPrivateSdk = async (registry: IFakeNpmRegistry): Promise<void> => {
      await seedPackage(registry, '@acme/sdk');
      registry.restrictPackage('@acme/sdk');
    };

    it.each([
      ['a publishConfig without a level (I-1)', { tag: 'latest' }],
      ['no publishConfig (I-3)', undefined],
    ])(
      'leaves an unscoped server out beside a private SDK with %s, on every run',
      async (_case, sdkPublishConfig) => {
        await seedPrivateSdk(home);
        const releasePath = stage({ serverName: 'acme-mcp', sdkPublishConfig });

        const first = await publish(releasePath);
        expect(first.exitCode, first.output).toBe(0);
        expect(versionsOf(home, '@acme/sdk')).toEqual(['1.0.0', '1.1.0']);
        expect(home.readPackument('@acme/sdk')?.access).toBe('restricted');
        expect(home.readPackument('acme-mcp')).toBeUndefined();
        // It is said before the SDK is published.
        const notice = first.output.indexOf('acme-mcp is not published');
        expect(notice).toBeGreaterThan(-1);
        expect(notice).toBeLessThan(first.output.indexOf('+ @acme/sdk@1.1.0'));

        const second = await publish(releasePath);
        expect(second.exitCode, second.output).toBe(0);
        expect(home.readPackument('acme-mcp')).toBeUndefined();
      },
      testTimeoutMs,
    );

    it.each([
      ['acme-mcp', 503],
      ['acme-mcp', 401],
      ['@acme/sdk', 503],
    ])(
      'stops before anything is published when npm view of %s answers %i once (N-1)',
      async (name, status) => {
        await seedPrivateSdk(home);
        home.failNext('GET', name, status);
        const releasePath = stage({ serverName: 'acme-mcp' });
        const publishedBefore = home.sentLevels.length;
        const { exitCode, output } = await publish(releasePath);

        expect(exitCode, output).toBe(1);
        expect(home.sentLevels).toHaveLength(publishedBefore);
        expect(output).toContain(`whether it has ${name}`);
        expect(output).toMatch(new RegExp(String.raw`npm view said: E${String(status)}: \S`));
      },
      testTimeoutMs,
    );

    it.each(['acme-mcp', '@acme/sdk-mcp'])(
      'leaves the new server %s out under trusted publishing, though an .npmrc holds a token (N-1)',
      async (serverName) => {
        await seedPrivateSdk(home);
        const { exitCode, output } = await publish(stage({ serverName }), oidcLogin);

        expect(exitCode, output).toBe(0);
        expect(versionsOf(home, '@acme/sdk')).toEqual(['1.0.0', '1.1.0']);
        expect(home.readPackument(serverName)).toBeUndefined();
        expect(output).toContain(`${serverName} is not published to npm`);
        expect(output).toContain('publishConfig.access');
        expect(output).toContain('a token that may read it');
      },
      testTimeoutMs,
    );

    it.each([
      ['@acme/sdk-mcp', 'restricted'],
      ['@acme/sdk-mcp', 'public'],
      ['acme-mcp', 'public'],
    ])(
      'publishes %s, which the registry does not show, under trusted publishing at its own level %s',
      async (serverName, access) => {
        await seedPrivateSdk(corp);
        const releasePath = stage({
          serverName,
          npmrc: corpNpmrc('registry'),
          serverPublishConfig: { access },
        });
        const { exitCode, output } = await publish(releasePath, oidcLogin);

        expect(exitCode, output).toBe(0);
        expect(versionsOf(corp, serverName)).toEqual(['1.1.0']);
        expect(corp.sentLevels.at(-1)).toBe(access);
        expect(output).toContain(`--access ${access}`);
      },
      testTimeoutMs,
    );

    it.each([
      ['@acme/sdk-mcp', 'Restricted'],
      ['acme-mcp', 'restricted'],
    ])(
      'leaves %s out under trusted publishing when its own level is %s, which npm would not take',
      async (serverName, access) => {
        await seedPrivateSdk(home);
        const releasePath = stage({ serverName, serverPublishConfig: { access } });
        const { exitCode, output } = await publish(releasePath, oidcLogin);

        expect(exitCode, output).toBe(0);
        expect(versionsOf(home, '@acme/sdk')).toEqual(['1.0.0', '1.1.0']);
        expect(home.readPackument(serverName)).toBeUndefined();
      },
      testTimeoutMs,
    );

    it.each([
      ['a private server private', 'restricted', undefined, 'restricted'],
      ['a public server public', 'public', undefined, 'public'],
      ['a server at its own level', 'public', 'restricted', 'restricted'],
      ['a server at its own level', 'restricted', 'public', 'public'],
    ])(
      'keeps %s when it was %s and the npm config says public (P-1)',
      async (_case, before, ownLevel, after) => {
        await seedPrivateSdk(corp);
        await seedPackage(corp, '@acme/sdk-mcp');
        if (before === 'restricted') {
          corp.restrictPackage('@acme/sdk-mcp');
        }
        const releasePath = stage({
          npmrc: `${corpNpmrc('registry')}access=public
`,
          sdkPublishConfig: { access: 'restricted' },
          ...(ownLevel === undefined ? {} : { serverPublishConfig: { access: ownLevel } }),
        });
        const { exitCode, output } = await publish(releasePath);

        expect(exitCode, output).toBe(0);
        expect(versionsOf(corp, '@acme/sdk-mcp')).toEqual(['1.0.0', '1.1.0']);
        expect(corp.sentLevels.at(-1)).toBe(ownLevel ?? null);
        expect(corp.readPackument('@acme/sdk-mcp')?.access).toBe(after);
        expect(corp.readPackument('@acme/sdk')?.access).toBe('restricted');
      },
      testTimeoutMs,
    );

    it.each([false, true])(
      'is left out before the SDK is published when its own level is one npm does not know (P-2; on the registry: %s)',
      async (isOnRegistry) => {
        await seedPrivateSdk(corp);
        if (isOnRegistry) {
          await seedPackage(corp, '@acme/sdk-mcp');
        }
        const versionsBefore = versionsOf(corp, '@acme/sdk-mcp');
        const { exitCode, output } = await publish(
          stage({
            npmrc: corpNpmrc('registry'),
            serverPublishConfig: { access: 'Restricted' },
          }),
        );

        expect(exitCode, output).toBe(0);
        expect(versionsOf(corp, '@acme/sdk-mcp')).toEqual(versionsBefore);
        const notice = output.indexOf("is 'Restricted', which npm does not know");
        expect(notice).toBeGreaterThan(-1);
        expect(notice).toBeLessThan(output.indexOf('+ @acme/sdk@1.1.0'));
      },
      testTimeoutMs,
    );

    it(
      "ends with npm's own error when the registry refuses a server at its own level",
      async () => {
        await seedPrivateSdk(corp);
        corp.failNext('PUT', '@acme/sdk-mcp', 404);
        const releasePath = stage({
          npmrc: corpNpmrc('registry'),
          serverPublishConfig: { access: 'restricted' },
        });
        const { exitCode, output } = await publish(releasePath, oidcLogin);

        expect(exitCode).toBe(1);
        expect(output).toContain('E404');
        expect(versionsOf(corp, '@acme/sdk')).toEqual(['1.0.0', '1.1.0']);
      },
      testTimeoutMs,
    );

    it(
      'publishes a server the registry has under trusted publishing',
      async () => {
        await seedPrivateSdk(home);
        await seedPackage(home, 'acme-mcp');
        const { exitCode, output } = await publish(stage({ serverName: 'acme-mcp' }), oidcLogin);

        expect(exitCode, output).toBe(0);
        expect(versionsOf(home, 'acme-mcp')).toEqual(['1.0.0', '1.1.0']);
      },
      testTimeoutMs,
    );

    it(
      'is private beside a private SDK, whatever other keys its publishConfig has (I-1)',
      async () => {
        await seedPrivateSdk(corp);
        const sdkPublishConfig = { registry: `${corp.origin}/`, tag: 'latest' };
        const releasePath = stage({ sdkPublishConfig, npmrc: corpNpmrc('unused') });
        const { exitCode, output } = await publish(releasePath);

        expect(exitCode, output).toBe(0);
        expect(corp.readPackument('@acme/sdk-mcp')?.access).toBe('restricted');
        expect(corp.sentLevels.at(-1)).toBe('restricted');
        expect(hasPublish(home)).toBe(false);
      },
      testTimeoutMs,
    );

    it(
      'is public beside an SDK whose publishConfig says public, among other keys (I-2)',
      async () => {
        const releasePath = stage({ sdkPublishConfig: { access: 'public', tag: 'latest' } });
        const { exitCode, output } = await publish(releasePath);

        expect(exitCode, output).toBe(0);
        expect(home.readPackument('@acme/sdk')?.access).toBe('public');
        expect(home.readPackument('@acme/sdk-mcp')?.access).toBe('public');
      },
      testTimeoutMs,
    );

    it(
      "names no level for a server the registry has, and keeps the SDK's from it",
      async () => {
        await seedPackage(home, '@acme/sdk');
        await seedPackage(home, '@acme/sdk-mcp');
        home.restrictPackage('@acme/sdk-mcp');
        const { exitCode, output } = await publish(
          stage({ sdkPublishConfig: { access: 'public', tag: 'latest' } }),
        );

        expect(exitCode, output).toBe(0);
        expect(home.readPackument('@acme/sdk-mcp')?.access).toBe('restricted');
        expect(versionsOf(home, '@acme/sdk-mcp')).toEqual(['1.0.0', '1.1.0']);
      },
      testTimeoutMs,
    );

    it(
      'stops at a registry that does not say who may see the SDK, with advice that stays there (M-3)',
      async () => {
        const silent = await startFakeNpmRegistry({
          isPrivatePackageTaken: true,
          isVisibilityHidden: true,
        });
        try {
          await seedPrivateSdk(silent);
          const npmrc = `registry=${silent.origin}/\n${silent.origin.replace('http:', '')}/:_authToken=${corpToken}\n`;
          const stopped = await publish(stage({ npmrc }));

          expect(stopped.exitCode).toBe(1);
          expect(versionsOf(silent, '@acme/sdk')).toEqual(['1.0.0']);
          expect(stopped.output).toContain(`${silent.origin}/ did not say`);
          expect(stopped.output).toContain('"access": "restricted"');

          const advised = await publish(
            stage({ npmrc, serverPublishConfig: { access: 'restricted' } }),
          );
          expect(advised.exitCode, advised.output).toBe(0);
          expect(silent.readPackument('@acme/sdk-mcp')?.access).toBe('restricted');
          expect(hasPublish(home)).toBe(false);
        } finally {
          await silent.stop();
        }
      },
      testTimeoutMs,
    );
  });
});
