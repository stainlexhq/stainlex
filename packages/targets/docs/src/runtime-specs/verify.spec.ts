import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IDocsSdkJson } from '../../runtime/interfaces/i-docs-sdk-json.js';
import { buildReferenceRoutes } from '../../runtime/lib/routes.js';
import type { DocsSiteProblem } from '../interfaces/i-docs-site-problem.js';
import { buildResource, buildSdkJson } from '../test-support/docs-sdk-json.spec-support.js';

const runtimeDirectory = fileURLToPath(new URL('../../runtime/', import.meta.url));

/** Git for Windows' bash, which may not be on `PATH`; `bash` elsewhere. */
const gitBash = 'C:/Program Files/Git/bin/bash.exe';
const bash = process.platform === 'win32' && existsSync(gitBash) ? gitBash : 'bash';

const curlSample = "curl https://api.example.com/pets \\\n    -H 'Accept: application/json'\n";

/** `verify.mjs` over a built site (M20 task 1553), run as a user or `stainlex build` runs it. */
describe('verify.mjs', () => {
  let site = '';

  /** The document of a small API whose samples are all this one. */
  function sdkWith(curl: string, powershell = 'Write-Output 1\n'): IDocsSdkJson {
    const sdk = buildSdkJson([buildResource('größe', ['list'])], ['typescript', 'http']);
    const setAll = (key: string, content: string): object =>
      Object.fromEntries(
        Object.keys(sdk.snippets[key] ?? {}).map((path) => [path, { default: { content } }]),
      );
    return {
      ...sdk,
      snippets: {
        ...sdk.snippets,
        'http.curl': setAll('http.curl', curl),
        'http.powershell': setAll('http.powershell', powershell),
      } as IDocsSdkJson['snippets'],
    };
  }

  function write(path: string, content: string): void {
    mkdirSync(dirname(join(site, path)), { recursive: true });
    writeFileSync(join(site, path), content);
  }

  /** Writes every page and twin of the reference, as `astro build` does. */
  function writeBuiltSite(sdk: IDocsSdkJson, basePath = '/api', format = 'directory'): void {
    for (const { path } of buildReferenceRoutes(sdk, basePath)) {
      write(`dist${path}${format === 'directory' ? '/index.html' : '.html'}`, '');
      write(`dist${path}.md`, '');
      write(`dist${path}/index.md`, '');
    }
    write(`dist${basePath}/llms.txt`, '');
    write('dist/llms.txt', '');
  }

  function verify(
    sdk: IDocsSdkJson,
    args: readonly string[] = ['dist'],
  ): { problems: readonly DocsSiteProblem[]; exitCode: number | null } {
    write('src/stainlex/sdk.json', JSON.stringify(sdk));
    const { stdout, stderr, status } = spawnSync(
      process.execPath,
      ['src/stainlex/verify.mjs', `--bash=${bash}`, '--pwsh=no-such-pwsh', ...args],
      { cwd: site, encoding: 'utf8' },
    );
    expect(stderr).not.toContain('Error');
    const problems = stdout
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as DocsSiteProblem)
      .filter((problem) => problem.kind !== 'toolMissing' || problem.tool !== 'pwsh');
    return { problems, exitCode: status };
  }

  beforeEach(() => {
    site = mkdtempSync(join(tmpdir(), 'stainlex verify '));
    cpSync(join(runtimeDirectory, 'verify.mjs'), join(site, 'src/stainlex/verify.mjs'));
    cpSync(join(runtimeDirectory, 'lib/routes.ts'), join(site, 'src/stainlex/lib/routes.ts'));
  });

  afterEach(() => {
    rmSync(site, { recursive: true, force: true });
  });

  it.each([
    ['/api', 'directory'],
    ['/de/reference', 'directory'],
    ['/api', 'file'],
  ])('accepts a whole site at %s, built in the %s format', (basePath, format) => {
    const sdk = sdkWith(curlSample);
    writeBuiltSite(sdk, basePath, format);

    expect(verify(sdk)).toEqual({ problems: [], exitCode: 0 });
  });

  it('names a missing page and a missing twin', () => {
    const sdk = sdkWith(curlSample);
    writeBuiltSite(sdk);
    rmSync(join(site, 'dist/api/typescript/resources/größe/methods/list/index.html'));
    rmSync(join(site, 'dist/api/resources/größe.md'));

    expect(verify(sdk)).toEqual({
      problems: [
        {
          kind: 'routeMissing',
          file: 'api/typescript/resources/größe/methods/list/index.html',
          page: 'größe.list (typescript)',
        },
        { kind: 'routeMissing', file: 'api/resources/größe.md', page: 'größe (http)' },
      ],
      exitCode: 1,
    });
  });

  it('reports a site with no reference page as a missing integration', () => {
    write('dist/index.html', '');
    write('dist/llms.txt', '');

    expect(verify(sdkWith(curlSample))).toEqual({
      problems: [{ kind: 'integrationMissing', directory: 'dist' }],
      exitCode: 1,
    });
  });

  it('says so, and fails nothing, when the site is not where it is told to look', () => {
    expect(verify(sdkWith(curlSample))).toEqual({
      problems: [{ kind: 'siteMissing', directory: 'dist' }],
      exitCode: 0,
    });
  });

  it('does not take the site of an earlier build for the one just built', () => {
    const sdk = sdkWith(curlSample);
    writeBuiltSite(sdk);
    for (const path of readdirSync(join(site, 'dist'), { recursive: true, encoding: 'utf8' })) {
      utimesSync(join(site, 'dist', path), 1_000, 1_000);
    }
    const args = ['dist', '--built-after=2000000'];

    expect(verify(sdk, args)).toEqual({
      problems: [{ kind: 'siteMissing', directory: 'dist' }],
      exitCode: 0,
    });

    // One page of this build is enough: a site can hold older files, such as those of public/.
    write('dist/api/index.html', '');

    expect(verify(sdk, args)).toEqual({ problems: [], exitCode: 0 });
  });

  it('reports a curl snippet that bash -n rejects, with no built site needed', () => {
    const { problems, exitCode } = verify(sdkWith("curl 'https://api.example.com\n"), []);

    expect(problems).toEqual([
      {
        kind: 'sampleInvalid',
        snippet: 'http.curl default',
        stainlessPath: '(resource) größe > (method) list',
        message: expect.stringContaining('unexpected EOF') as string,
      },
    ]);
    expect(exitCode).toBe(1);
  });

  it('never runs a sample', () => {
    const marker = join(site, 'ran').replaceAll('\\', '/');

    expect(verify(sdkWith(`echo ran > '${marker}'\n`), []).problems).toEqual([]);
    expect(existsSync(marker)).toBe(false);
  });

  // Node takes `-n` for a bad option and fails, as the WSL launcher does when there is no Linux to start.
  it.each([
    ['is not there', 'no-such-bash'],
    ['does not work', process.execPath],
    ['is said to be missing', ''],
  ])('reports a bash that %s, and blames no sample', (_label, bashOption) => {
    write('src/stainlex/sdk.json', JSON.stringify(sdkWith("curl 'https://api.example.com\n")));

    const outcome = spawnSync(
      process.execPath,
      ['src/stainlex/verify.mjs', `--bash=${bashOption}`, '--pwsh=no-such-pwsh'],
      { cwd: site, encoding: 'utf8' },
    );

    expect(outcome.stdout).toBe(
      '{"kind":"toolMissing","tool":"bash"}\n{"kind":"toolMissing","tool":"pwsh"}\n',
    );
    expect(outcome.status).toBe(0);
  });

  // Windows PowerShell has the same parser class, so the parsing is covered where PowerShell 7 is not installed.
  it.skipIf(process.platform !== 'win32')(
    'reports a PowerShell snippet that does not parse',
    () => {
      const sdk = sdkWith(curlSample, "Invoke-RestMethod -Uri 'größe\n");
      write('src/stainlex/sdk.json', JSON.stringify(sdk));

      const outcome = spawnSync(
        process.execPath,
        ['src/stainlex/verify.mjs', `--bash=${bash}`, '--pwsh=powershell.exe'],
        { cwd: site, encoding: 'utf8' },
      );

      expect(JSON.parse(outcome.stdout)).toMatchObject({
        kind: 'sampleInvalid',
        snippet: 'http.powershell default',
        message: expect.stringContaining('terminator') as string,
      });
      expect(outcome.status).toBe(1);
    },
  );
});
