import { GithubGitHost } from '@stainlex/repo';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  cliModule,
  CliReleaseFixture,
  goModAt,
  listCodes,
  mergedEvent,
  pushToNext,
  sdkModule,
} from './cli-release.spec-support.js';
import { releaseHead } from './release-mode.spec-support.js';
import { git } from './sync-mode.spec-support.js';

/** A Go SDK and its CLI, each in a repository of its own (M10 tasks 822 and 833). */
describe('the release of a Go SDK and its CLI', () => {
  const fixture = new CliReleaseFixture();
  const { sdk } = fixture;

  beforeEach(() => fixture.start());

  afterEach(() => fixture.stop());

  it('opens a cli release PR after the sdk tag, at the next patch, with the sdk go.sum lines', async () => {
    const early = await fixture.runRelease('cli', pushToNext);
    expect(listCodes(early)).toEqual(['Release/CliNotInstallable warning']);
    expect(fixture.cliApi.listPulls('acme', 'acme-cli')).toEqual([]);

    const released = await fixture.releaseSdk();
    expect(released).toEqual({ diagnostics: [], error: null });
    expect(git(fixture.cliRemote, ['log', '-1', '--format=%s', 'next'])).toBe(
      `fix(deps): bump ${sdkModule} to v1.3.0`,
    );
    expect(git(fixture.cliRemote, ['diff', '--name-only', 'main', 'next']).split('\n')).toEqual([
      'go.mod',
      'go.sum',
    ]);
    expect(`${fixture.readCli('next', 'go.mod')}\n`).toBe(goModAt('v1.3.0'));
    expect(fixture.readCli('next', 'go.sum').split('\n')).toEqual([
      expect.stringMatching(/^example\.test\/acme\/acme-go v1\.3\.0 h1:\S+=$/u),
      expect.stringMatching(/^example\.test\/acme\/acme-go v1\.3\.0\/go\.mod h1:\S+=$/u),
    ]);

    expect((await fixture.runRelease('cli', pushToNext)).error).toBeNull();
    expect(fixture.cliApi.listPulls('acme', 'acme-cli').map(({ title }) => title)).toEqual([
      'release: 1.2.4',
    ]);
    expect(fixture.readCli(releaseHead, 'pkg/cmd/version.go')).toContain('"1.2.4"');
    expect(fixture.readCli(releaseHead, 'go.mod')).toContain(`module ${cliModule}\n`);
    expect(fixture.readCli(releaseHead, 'go.sum')).toBe(fixture.readCli('next', 'go.sum'));
  });

  it('changes nothing when the same release runs again', async () => {
    await fixture.releaseSdk();
    const tip = fixture.readCliTip('next');
    const merge = git(sdk.remote, ['rev-parse', 'main']);

    const again = await fixture.runRelease('sdk', mergedEvent('o/r', 'release: 1.3.0', merge));

    expect(again).toEqual({ diagnostics: [], error: null });
    expect(fixture.readCliTip('next')).toBe(tip);
  });

  it('moves the CLI to /v2 in the release PR of its version 2, and once only', async () => {
    await fixture.releaseSdk();
    fixture.pushToCliNext({ 'pkg/cmd/new.go': 'package cmd\n' }, 'feat!: rename every command');

    expect((await fixture.runRelease('cli', pushToNext)).error).toBeNull();
    expect(fixture.cliApi.listPulls('acme', 'acme-cli')[0]?.title).toBe('release: 2.0.0');
    expect(fixture.readCli(releaseHead, 'go.mod')).toContain(`module ${cliModule}/v2\n`);
    expect(fixture.readCli(releaseHead, 'cmd/acme/main.go')).toContain(`"${cliModule}/v2/pkg/cmd"`);
    expect(fixture.readCli(releaseHead, 'README.md')).toBe(
      `go install '${cliModule}/v2/cmd/acme@latest'`,
    );
    const tip = fixture.readCliTip(releaseHead);

    await fixture.runRelease('cli', pushToNext);
    expect(fixture.readCliTip(releaseHead)).toBe(tip);
  });

  it('opens no release PR for a CLI that replaces a module', async () => {
    await fixture.releaseSdk();
    const replaced = `${fixture.readCli('next', 'go.mod')}\n\nreplace ${sdkModule} => ../acme-go\n`;
    fixture.pushToCliNext({ 'go.mod': replaced }, 'fix: link the SDK');

    const outcome = await fixture.runRelease('cli', pushToNext);

    expect(listCodes(outcome)).toEqual(['Release/CliNotInstallable warning']);
    expect(fixture.cliApi.listPulls('acme', 'acme-cli')).toEqual([]);
  });

  it('says so when it cannot raise the CLI, and still releases the SDK', async () => {
    const tip = fixture.readCliTip('next');

    const outcome = await fixture.releaseSdk({});

    expect(outcome.error).toBeNull();
    expect(listCodes(outcome)).toEqual(['Release/CliNotBumped warning']);
    expect(fixture.listSdkReleases()).toEqual(['v1.3.0']);
    expect(fixture.readCliTip('next')).toBe(tip);
  });

  it('leaves a CLI whose config pins the SDK version', async () => {
    sdk.writeConfig(
      '  cli:\n    production_repo: acme/acme-cli\n    options: { go_sdk_version: v1.0.0 }\n',
    );
    const tip = fixture.readCliTip('next');

    expect(listCodes(await fixture.releaseSdk())).toEqual(['Release/CliNotBumped note']);
    expect(fixture.readCliTip('next')).toBe(tip);
  });

  it('uploads no asset twice for a cli release', async () => {
    await fixture.releaseSdk();
    await fixture.runRelease('cli', pushToNext);
    const merge = fixture.readCliTip(releaseHead);
    git(fixture.cliRemote, ['update-ref', 'refs/heads/main', merge]);
    const event = mergedEvent('acme/acme-cli', 'release: 1.2.4', merge);

    expect(await fixture.runRelease('cli', event)).toEqual({ diagnostics: [], error: null });
    const [release] = fixture.cliApi.listReleases('acme', 'acme-cli');
    expect(release?.tag_name).toBe('v1.2.4');
    expect(release?.assets).toEqual([]);

    // GoReleaser, which the tag starts, uploads its archives; the action's second run leaves them.
    const host = new GithubGitHost({
      owner: 'acme',
      repository: 'acme-cli',
      tokenInput: 'token',
      environmentToken: undefined,
      apiBaseUrl: fixture.cliApi.origin,
      uploadBaseUrl: fixture.cliApi.origin,
    });
    await host.uploadAsset(String(release?.id), {
      name: 'acme_1.2.4_linux_amd64.tar.gz',
      contentType: 'application/gzip',
      bytes: Buffer.from('archive'),
    });
    // The config names an asset as the archive is named, so a second upload would show.
    sdk.writeConfig(
      [
        '  cli:',
        '    production_repo: acme/acme-cli',
        '    publish:',
        '      github:',
        '        release_assets: [{ path: README.md, name: acme_1.2.4_linux_amd64.tar.gz }]',
        '',
      ].join('\n'),
    );
    const before = fixture.cliApi.listRecordedRequests().length;

    expect((await fixture.runRelease('cli', event)).error).toBeNull();
    const writes = fixture.cliApi
      .listRecordedRequests()
      .slice(before)
      .filter(({ method }) => method !== 'GET');
    expect(writes).toEqual([]);
    expect(fixture.cliApi.listReleases('acme', 'acme-cli')[0]?.assets).toHaveLength(1);
  });
});
