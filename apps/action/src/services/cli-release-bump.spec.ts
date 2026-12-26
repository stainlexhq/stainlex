import { chmodSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IActionModeOutcome } from '../interfaces/i-action-mode-outcome.js';
import {
  CliReleaseFixture,
  extraModule,
  goModAt,
  listCodes,
  mergedEvent,
  pushToNext,
  sdkModule,
} from './cli-release.spec-support.js';
import { git } from './sync-mode.spec-support.js';

/** The only finding of a run whose CLI was not raised. */
function readFinding(outcome: IActionModeOutcome): string {
  const [finding] = outcome.diagnostics;
  return `${String(finding?.message)} ${String(finding?.fix)}`;
}

/** What stops or changes the bump of a CLI, and what the customer reads then (M10 release review, I1 to I4 and M1). */
describe('the bump of a CLI after its Go SDK is released', () => {
  const fixture = new CliReleaseFixture();
  const { sdk } = fixture;

  beforeEach(() => fixture.start());

  afterEach(() => fixture.stop());

  /** Runs the merged release pull request's job once more. */
  function runAgain(): Promise<IActionModeOutcome> {
    const merge = sdk.readRemoteTip('main');
    return fixture.runRelease('sdk', mergedEvent('o/r', 'release: 1.3.0', merge));
  }

  /** Checks that the SDK is released, the CLI is not raised, and the finding says both. */
  function expectNotBumped(outcome: IActionModeOutcome, tip: string, severity = 'error'): string {
    expect(outcome.error).toBeNull();
    expect(listCodes(outcome)).toEqual([`Release/CliNotBumped ${severity}`]);
    expect(fixture.listSdkReleases()).toEqual(['v1.3.0']);
    expect(fixture.readCliTip('next')).toBe(tip);
    const text = readFinding(outcome);
    expect(text).toContain('The Go SDK is released');
    expect(text).not.toContain('--integrate, the target');
    return text;
  }

  it('gives the CLI the modules a new SDK version requires', async () => {
    await fixture.addSdkDependency();

    expect(await fixture.releaseSdk()).toEqual({ diagnostics: [], error: null });

    expect(git(fixture.cliRemote, ['diff', '--name-only', 'main', 'next']).split('\n')).toEqual([
      'go.mod',
      'go.sum',
    ]);
    const goMod = fixture.readCli('next', 'go.mod');
    expect(goMod).toContain(`${sdkModule} v1.3.0`);
    expect(goMod).toContain(`${extraModule} v0.1.0 // indirect`);
    expect(goMod).toContain('// Ours.');
    expect(fixture.readCli('next', 'go.sum')).toMatch(
      /^example\.test\/acme\/extra v0\.1\.0 h1:\S+$/mu,
    );
  });

  it('raises no CLI that does not build with the new SDK', async () => {
    fixture.pushToCliNext(
      { 'pkg/cmd/gone.go': `package cmd\n\nimport sdk "${sdkModule}"\n\nvar _ = sdk.Gone\n` },
      'feat: use what the SDK removed',
    );
    const tip = fixture.readCliTip('next');

    const text = expectNotBumped(await fixture.releaseSdk(), tip);

    expect(text).toContain('sdk.Gone');
    expect(text).toContain('run this job again');
  });

  it('says how to raise a CLI whose SDK was released before it', async () => {
    const outcome = await fixture.runRelease('cli', pushToNext);

    expect(listCodes(outcome)).toEqual(['Release/CliNotInstallable warning']);
    expect(readFinding(outcome)).toContain('already released');
    expect(readFinding(outcome)).toContain('go mod tidy');
  });

  it('links the setup page when the CLI has no release-please config yet', async () => {
    const tree = git(fixture.cliRemote, ['mktree']);
    const empty = git(fixture.cliRemote, [
      'commit-tree',
      '-p',
      'main',
      '-m',
      'chore: drop it',
      tree,
    ]);
    git(fixture.cliRemote, ['update-ref', 'refs/heads/main', empty]);
    await fixture.releaseSdk();

    const { error } = await fixture.runRelease('cli', pushToNext);

    expect(error?.message).toContain('release-please-config.json');
    expect(error?.message).toContain('docs/cli/guides/release-a-cli.md');
  });

  it('says what to do when the push is refused, and does only what is left when run again', async () => {
    const hook = join(fixture.cliRemote, 'hooks/pre-receive');
    writeFileSync(hook, '#!/bin/sh\necho "next is protected" >&2\nexit 1\n');
    chmodSync(hook, 0o755);
    const text = expectNotBumped(await fixture.releaseSdk(), fixture.readCliTip('next'));
    expect(text).toContain('next is protected');
    expect(text).toContain('contents: write');
    expect(text).toContain('run this job again');

    rmSync(hook);
    expect(await runAgain()).toEqual({ diagnostics: [], error: null });
    expect(fixture.readCli('next', 'go.mod')).toBe(goModAt('v1.3.0').trimEnd());
    expect(fixture.listSdkReleases()).toEqual(['v1.3.0']);
  });

  it("names the 'next' branch the CLI's repository lacks", async () => {
    const tip = fixture.readCliTip('next');
    git(fixture.cliRemote, ['update-ref', '-d', 'refs/heads/next']);
    git(fixture.cliWorkspace, ['update-ref', '-d', 'refs/remotes/origin/next']);

    const outcome = await fixture.releaseSdk();

    git(fixture.cliRemote, ['update-ref', 'refs/heads/next', tip]);
    expect(expectNotBumped(outcome, tip)).toContain("has no 'next' branch");
  });

  it('names the key a CLI without a production_repo needs', async () => {
    sdk.writeConfig('  cli: {}\n');

    const text = expectNotBumped(await fixture.releaseSdk(), fixture.readCliTip('next'), 'warning');

    expect(text).toContain('targets.cli.production_repo');
  });

  it('releases the SDK when the checkout of the CLI failed', async () => {
    const inputs = { cli_path: join(sdk.root, 'not-checked-out') };

    const text = expectNotBumped(await fixture.releaseSdk(inputs), fixture.readCliTip('next'));

    expect(text).toContain('cli_path');
  });

  it('waits for the module proxy to have the new version', async () => {
    fixture.proxyMissesLeft = 2;

    expect(await fixture.releaseSdk()).toEqual({ diagnostics: [], error: null });

    expect(fixture.readCli('next', 'go.mod')).toBe(goModAt('v1.3.0').trimEnd());
    expect(fixture.progress).toHaveLength(2);
    expect(fixture.progress[1]).toContain('attempt 2');
  });

  it('gives up on the module proxy after five minutes, and says what a private SDK needs', async () => {
    fixture.proxyMissesLeft = Number.POSITIVE_INFINITY;

    const text = expectNotBumped(await fixture.releaseSdk(), fixture.readCliTip('next'));

    expect(text).toContain(`${sdkModule}@v1.3.0`);
    expect(text).toContain('GOPRIVATE');
    expect(fixture.waitedMs).toBeGreaterThan(200_000);
    expect(fixture.waitedMs).toBeLessThanOrEqual(300_000);
  });

  it('keeps a prerelease of the SDK out of a stable CLI', async () => {
    fixture.pushToCliNext({ 'go.mod': goModAt('v1.2.3') }, 'fix: require a stable SDK');
    const tip = fixture.readCliTip('next');

    const outcome = await fixture.releaseSdk(undefined, 'release: 1.3.0-beta.1');

    expect(outcome.error).toBeNull();
    expect(listCodes(outcome)).toEqual(['Release/CliNotBumped note']);
    expect(readFinding(outcome)).toContain('prerelease');
    expect(fixture.readCliTip('next')).toBe(tip);
  });
});
