import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';
import { type Diagnostic, PositionEncoding, Workspace } from '@astral-sh/ruff-wasm-nodejs';
import { FormatterFailedException } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { ruffSettings } from '../constants/ruff-settings.constant.js';
import { createTestPythonModule, skeletonFixtureDirectory } from './python-fixture.spec-support.js';
import { RuffFormatter } from './ruff.formatter.js';

/** The conformance fixture whose pagination schemes the third SDK adds to the skeleton. */
const paginationFixtureDirectory = fileURLToPath(
  new URL('../../../../conformance/fixtures/pagination/', import.meta.url),
);

/** The fixture directory of the `resources` SDK. */
const resourcesFixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/target-python/resources/', import.meta.url),
);

/** The pagination schemes an observed page covers, so the writer can write them. */
const writtenSchemeNames = ['cursor_page', 'cursor_id_page', 'search_page'];

/**
 * Builds the models of the fixture SDKs: the skeleton, the resources fixture and the skeleton with
 * every pagination scheme.
 */
async function buildFixtureModels(): Promise<ISdkModel[]> {
  const skeleton = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
  const schemes = await buildFixtureModel(paginationFixtureDirectory, ['python']);
  return [
    skeleton,
    await buildFixtureModel(resourcesFixtureDirectory, ['python']),
    {
      ...skeleton,
      paginationSchemes: schemes.paginationSchemes.filter(({ name }) =>
        writtenSchemeNames.includes(name),
      ),
    },
  ];
}

/** The generator version the specs stamp. */
const generatorVersion = '0.0.0-spec';

/**
 * SHA-256 of the `client-core` SDK's `_client.py` on Windows. Task 520 compares the ubuntu run's
 * hash with this one; a difference there is a cross-OS difference, never a reason to re-pin.
 */
const clientCoreClientSha256 = 'd6d8cb218525972020884156ebb10ef8693cbd1ad29e867efc49de6a9e547198';

/** The pinned WASM build. A bump is deliberate and re-pins `windowsResultSha256` below. */
const pinnedRuffVersion = '0.17.3';

/**
 * SHA-256 of the formatted `messyCrlf` on Windows with ruff-wasm-nodejs 0.17.3 (folded in from the
 * task 312 spike; the adapter's cited settings give the spike's bytes unchanged). Task 328's Linux run must give the same
 * bytes; a difference there is a cross-OS difference, never a reason to re-pin.
 */
const windowsResultSha256 = '26394670f8ddc2e8bb29143e179e74d71abe756ef26c0455f71bc4c3588b6ac2';

/** Unsorted imports, odd spacing, a docstring example and a line over 120 characters, with CRLF. */
const messyCrlf = [
  'import os, sys',
  'from typing import Dict',
  'import json',
  'def f(a,b):',
  '    """Doc.',
  '',
  '    >>> f( 1,2 )',
  '    """',
  `    return {"k":a,   "v":b, "long": "${'x'.repeat(130)}"}`,
  '',
].join('\r\n');

const requirePackage = createRequire(import.meta.url);

/** The installed WASM package's manifest, for its version. */
interface IRuffPackageManifest {
  version: string;
}

describe('RuffFormatter', () => {
  const formatter = new RuffFormatter();

  it('sorts imports, formats to the Stainless settings, and writes LF only', async () => {
    const { path, content } = await formatter.format({ path: 'src/acme/a.py', content: messyCrlf });

    expect(path).toBe('src/acme/a.py');
    expect(content).not.toContain('\r');
    expect(
      content.startsWith('import os\nimport sys\nimport json\nfrom typing import Dict\n'),
    ).toBe(true);
    expect(content).toContain('def f(a, b):');
    expect(content).toContain('>>> f(1, 2)');
    expect(content).toContain('    return {\n        "k": a,');
  });

  it('is idempotent: formatting its own output gives the same bytes', async () => {
    const once = await formatter.format({ path: 'a.py', content: messyCrlf });
    const twice = await formatter.format(once);

    expect(twice.content).toBe(once.content);
  });

  it('gives the same bytes for CRLF and LF input', async () => {
    const fromCrlf = await formatter.format({ path: 'a.py', content: messyCrlf });
    const fromLf = await formatter.format({
      path: 'a.py',
      content: messyCrlf.replaceAll('\r\n', '\n'),
    });

    expect(fromCrlf.content).toBe(fromLf.content);
  });

  it('leaves a file with no import block to sort to the formatter alone', async () => {
    const { content } = await formatter.format({ path: 'a.py', content: 'x  =  1\r\n' });

    expect(content).toBe('x = 1\n');
  });

  it('throws a FormatterFailedException naming the file for a syntax error', async () => {
    const failure = formatter.format({ path: 'src/acme/broken.py', content: 'def f(:\n  pass\n' });

    await expect(failure).rejects.toBeInstanceOf(FormatterFailedException);
    await expect(failure).rejects.toMatchObject({ path: 'src/acme/broken.py' });
    await expect(failure).rejects.toThrow(/^Could not format src\/acme\/broken\.py: /);
  });

  it('gives the pinned bytes with the pinned WASM build (the cross-OS check, task 328)', async () => {
    const manifest = requirePackage(
      '@astral-sh/ruff-wasm-nodejs/package.json',
    ) as IRuffPackageManifest;
    const { content } = await formatter.format({ path: 'a.py', content: messyCrlf });

    expect(manifest.version).toBe(pinnedRuffVersion);
    expect(createHash('sha256').update(content).digest('hex')).toBe(windowsResultSha256);
  });

  it('leaves an unsorted import block sorted after the formatter has run (I001 applied)', async () => {
    const { content } = await formatter.format({
      path: 'a.py',
      content: ['from typing import Dict', 'import json', 'import os', '', 'x = 1', ''].join('\n'),
    });

    expect(content).toBe(
      ['import os', 'import json', 'from typing import Dict', '', 'x = 1', ''].join('\n'),
    );
  });

  it('is a no-op on its own output over the whole skeleton SDK', async () => {
    const model = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
    const files = await createTestPythonModule().pythonWriter.write(model, {
      generatorVersion,
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    const pythonFiles = files.filter(({ path }) => path.endsWith('.py'));

    const again = await Promise.all(pythonFiles.map((file) => formatter.format(file)));

    expect(again).toEqual(pythonFiles);
  });

  it('reports no unused import (F401) in any fixture SDK', async () => {
    const unusedImportWorkspace = new Workspace(
      { ...ruffSettings, lint: { select: ['F401'] } },
      PositionEncoding.Utf16,
    );
    const findings: string[] = [];
    for (const model of await buildFixtureModels()) {
      const files = await createTestPythonModule().pythonWriter.write(model, {
        generatorVersion,
        sdkJson: null,
        dependencyReleases: new Map(),
      });
      for (const { path, content } of files.filter((file) => file.path.endsWith('.py'))) {
        const diagnostics = unusedImportWorkspace.check(content) as Diagnostic[];
        findings.push(...diagnostics.map(({ code, message }) => `${path}: ${code} ${message}`));
      }
    }

    expect(findings).toEqual([]);
  });

  it('gives the recorded bytes for the client-core SDK _client.py (the cross-OS check, task 520)', async () => {
    const model = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
    const files = await createTestPythonModule().pythonWriter.write(model, {
      generatorVersion,
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    const clientFile = files.find(({ path }) => path.endsWith('/_client.py'));

    expect(
      createHash('sha256')
        .update(clientFile?.content ?? '')
        .digest('hex'),
    ).toBe(clientCoreClientSha256);
  });
});
