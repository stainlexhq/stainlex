import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));

/**
 * Asks `tools/verify-wiki.py` which markdown files it holds to the wiki's rules.
 *
 * @param paths POSIX paths relative to the repository
 * @returns `checked` or `skipped` for each path, in order
 */
function classify(paths: readonly string[]): string[] {
  const outcome = spawnSync(
    'python',
    [join(repositoryRoot, 'tools', 'verify-wiki.py'), '--classify'],
    { encoding: 'utf8', input: paths.join('\n'), windowsHide: true },
  );
  expect(outcome.status).toBe(0);
  return outcome.stdout.split(/\r?\n/).filter((line) => line !== '');
}

/** Lists the tracked markdown files outside `test/` and `agent-brain/`. */
function listTrackedMarkdown(): string[] {
  const outcome = spawnSync('git', ['ls-files', '*.md'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    windowsHide: true,
  });
  return outcome.stdout
    .split(/\r?\n/)
    .filter((path) => path !== '' && !path.startsWith('test/') && !path.startsWith('agent-brain/'));
}

describe('verify-wiki: which markdown is a wiki page', () => {
  it('skips the markdown an SDK runtime tree ships (the vendored qs licence and README) and its dist copies', () => {
    expect(
      classify([
        'packages/targets/typescript/runtime/src/internal/qs/LICENSE.md',
        'packages/targets/typescript/runtime/src/internal/qs/README.md',
        'apps/action/dist/tree/packages/targets/typescript/runtime/src/internal/qs/README.md',
        'node_modules/some-package/README.md',
        'test/parity/derivation-log.md',
        'agent-brain/memories/process/push-policy.md',
      ]),
    ).toEqual(['skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped']);
  });

  it('skips the CLI npm README, which ships to npmjs.com as written, and no other README under apps/', () => {
    expect(
      classify(['apps/cli/README.md', 'apps/action/README.md', 'apps/cli/docs/README.md']),
    ).toEqual(['skipped', 'checked', 'checked']);
  });

  it('skips the packed CLI output under apps/cli/release/, and no other markdown beside it', () => {
    expect(
      classify([
        'apps/cli/release/README.md',
        'apps/cli/release/dist/tree/packages/targets/typescript/runtime/src/internal/qs/README.md',
        'apps/cli/docs/release/notes.md',
      ]),
    ).toEqual(['skipped', 'skipped', 'checked']);
  });

  it('skips the root CHANGELOG.md, which release-please writes, and no other changelog', () => {
    expect(classify(['CHANGELOG.md', 'wiki/CHANGELOG.md', 'apps/cli/CHANGELOG.md'])).toEqual([
      'skipped',
      'checked',
      'checked',
    ]);
  });

  it('skips the generated agent skill, which agents install as written, and no other markdown under skills/', () => {
    expect(classify(['skills/stainlex/SKILL.md', 'skills/stainlex/notes.md'])).toEqual([
      'skipped',
      'checked',
    ]);
  });

  it('checks markdown under any other dist/ or runtime/ directory: only the runtime trees and the action bundle are skipped', () => {
    expect(
      classify([
        'packages/targets/typescript/dist/README.md',
        'packages/core/runtime/notes.md',
        'wiki/runtime/page.md',
        'apps/cli/dist/README.md',
      ]),
    ).toEqual(['checked', 'checked', 'checked', 'checked']);
  });

  it('checks every tracked markdown file outside test/ and the runtime trees, wiki pages included', () => {
    const tracked = listTrackedMarkdown().filter(
      (path) =>
        path !== 'apps/cli/README.md' &&
        path !== 'CHANGELOG.md' &&
        path !== 'skills/stainlex/SKILL.md' &&
        !(path.startsWith('packages/targets/') && path.split('/')[3] === 'runtime'),
    );

    expect(tracked).toContain('wiki/README.md');
    expect(tracked).toContain('wiki/02-spec/f19-serialisation-and-presence.md');
    expect(classify(tracked)).toEqual(tracked.map(() => 'checked'));
  });
});
