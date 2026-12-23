import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import {
  createTestTypesServices,
  skeletonFixtureDirectory,
} from './python-fixture.spec-support.js';
import { PyprojectFileService } from './pyproject-file.service.js';
import { PythonVersionRangeService } from './python-version-range.service.js';

const pyprojectFileService = new PyprojectFileService(
  createTestTypesServices().pythonLayoutService,
  new PythonVersionRangeService(),
);

/** Builds the pyproject of the skeleton fixture with the given Python target options. */
function buildPyproject(
  model: ISdkModel,
  pythonTarget: Partial<NonNullable<ISdkModel['pythonTarget']>> = {},
): string {
  return pyprojectFileService.buildPyproject({
    ...model,
    pythonTarget: { target: 'python', packageName: 'acme', ...pythonTarget },
  }).content;
}

describe('PyprojectFileService', () => {
  let model: ISdkModel;

  beforeAll(async () => {
    model = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
  });

  it('writes requires-python `>= 3.9` and the 3.9 to 3.14 classifiers by default', () => {
    const pyproject = buildPyproject(model);

    expect(pyproject).toContain('requires-python = ">= 3.9"\n');
    for (const minor of [9, 10, 11, 12, 13, 14]) {
      expect(pyproject).toContain(`  "Programming Language :: Python :: 3.${minor}",\n`);
    }
    expect(pyproject).toContain('  "Typing :: Typed",\n');
  });

  it('flows python_version_range into requires-python, the classifiers and the tools', () => {
    const pyproject = buildPyproject(model, { pythonVersionRange: '>=3.10' });

    expect(pyproject).toContain('requires-python = ">=3.10"\n');
    expect(pyproject).not.toContain('Python :: 3.9"');
    expect(pyproject).toContain('Python :: 3.10"');
    expect(pyproject).toContain('pythonVersion = "3.10"');
    expect(pyproject).toContain('target-version = "py310"');
  });

  it('keeps ruff on py38 for the 3.9 floor, as the references do', () => {
    const pyproject = buildPyproject(model);

    expect(pyproject).toContain('pythonVersion = "3.9"');
    expect(pyproject).toContain('target-version = "py38"');
  });

  it('writes the licence classifier last, only when the config sets one', () => {
    const licensed = buildPyproject(model, {
      licenseClassifier: 'License :: OSI Approved :: MIT License',
    });

    expect(buildPyproject(model)).not.toContain('License ::');
    expect(licensed).toContain(
      '  "Topic :: Software Development :: Libraries :: Python Modules",\n  "License :: OSI Approved :: MIT License"\n]',
    );
  });

  it('writes the aiohttp extra, and no websockets or webhooks extra when the SDK writes neither', () => {
    const pyproject = buildPyproject(model, {
      websocketsExtraName: 'realtime',
      standardwebhooksExtraName: 'webhooks',
    });

    expect(pyproject).toContain('aiohttp = ["aiohttp", "httpx_aiohttp>=0.1.9"]');
    expect(pyproject).not.toContain('realtime');
    expect(pyproject).not.toContain('webhooks');
  });

  it('writes the Rye form on a Rye edition and the uv form when use_uv is set', () => {
    const rye = buildPyproject(model);
    const uv = buildPyproject(model, { useUv: true });

    expect(rye).toContain('[tool.rye]\nmanaged = true');
    expect(rye).toContain('    "nox",\n');
    expect(rye).not.toContain('[tool.uv]');
    expect(uv).toContain('[tool.uv]\nmanaged = true\nrequired-version = ">=0.9"');
    expect(uv).toContain('[dependency-groups]');
    expect(uv).not.toContain('[tool.rye]');
    expect(uv).not.toContain('"nox"');
  });

  it.each([
    [
      'python.2025-11-20 with use_uv unset',
      'python: { package_name: acme, edition: python.2025-11-20 }',
      true,
    ],
    [
      'python.2025-10-08 with use_uv unset',
      'python: { package_name: acme, edition: python.2025-10-08 }',
      false,
    ],
    [
      'python.2025-11-20 opted out with use_uv: false',
      'python: { package_name: acme, edition: python.2025-11-20, options: { use_uv: false } }',
      false,
    ],
  ])('picks the form from the edition (%s)', async (_name, pythonConfig, isUv) => {
    const directory = mkdtempSync(join(tmpdir(), 'stainlex-python-edition-'));
    try {
      cpSync(skeletonFixtureDirectory, directory, { recursive: true });
      const configPath = join(directory, 'stainless.yml');
      writeFileSync(
        configPath,
        readFileSync(configPath, 'utf8').replace('python: { package_name: acme }', pythonConfig),
      );
      const editionModel = await buildFixtureModel(directory, ['python']);
      const pyproject = pyprojectFileService.buildPyproject(editionModel).content;

      expect(pyproject.includes('[tool.uv]')).toBe(isUv);
      expect(pyproject.includes('[tool.rye]')).toBe(!isUv);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('treats use_uv false as Rye', () => {
    expect(buildPyproject(model, { useUv: false })).toContain('[tool.rye]');
  });

  it('writes the tool sections: ruff 120, pyright strict 1.1.399 and mypy 1.17', () => {
    const pyproject = buildPyproject(model);

    expect(pyproject).toContain('line-length = 120\n');
    expect(pyproject).toContain('typeCheckingMode = "strict"\n');
    expect(pyproject).toContain('"pyright==1.1.399"');
    expect(pyproject).toContain('"mypy==1.17"');
    expect(pyproject).toContain("exclude = ['src/acme/_files.py', '_dev/.*.py', 'tests/.*']");
    expect(pyproject).toContain('known-first-party = ["acme", "tests"]');
    expect(pyproject).toContain('packages = ["src/acme"]');
  });

  it('leaves no placeholder behind and ends with one newline', () => {
    const pyproject = buildPyproject(model);

    expect(pyproject).not.toMatch(/\{(package|pythonVersion|ruffTarget)\}/);
    expect(pyproject.endsWith('\n')).toBe(true);
    expect(pyproject.endsWith('\n\n')).toBe(false);
  });

  it("writes H's project URLs, readme hook and dynamic readme from the resolved production_repo (task 1377, F22, F37)", () => {
    const repository = 'plastic-labs/honcho-python-core';
    const pyproject = buildPyproject(model, { productionRepo: `${repository}#main` });

    // H pyproject.toml:5,37-39,92,118-127@9be4f05, the repository's `#branch` left out.
    expect(pyproject).toContain(
      'version = "0.1.0-alpha.1"\ndynamic = ["readme"]\ndependencies = [',
    );
    expect(pyproject).toContain(
      [
        '[project.urls]',
        `Homepage = "https://github.com/${repository}"`,
        `Repository = "https://github.com/${repository}"`,
        '',
        '[project.optional-dependencies]',
      ].join('\n'),
    );
    expect(pyproject).toContain('requires = ["hatchling==1.26.3", "hatch-fancy-pypi-readme"]\n');
    expect(pyproject).toContain(
      [
        '  "tests/*",',
        ']',
        '',
        '[tool.hatch.metadata.hooks.fancy-pypi-readme]',
        'content-type = "text/markdown"',
        '',
        '[[tool.hatch.metadata.hooks.fancy-pypi-readme.fragments]]',
        'path = "README.md"',
        '',
        '[[tool.hatch.metadata.hooks.fancy-pypi-readme.substitutions]]',
        '# replace relative links with absolute links',
        "pattern = '\\[(.+?)\\]\\(((?!https?://)\\S+?)\\)'",
        `replacement = '[\\1](https://github.com/${repository}/tree/main/\\g<2>)'`,
        '',
        '[tool.pytest.ini_options]',
      ].join('\n'),
    );
  });

  it('writes none of them when no repository resolves (UNCONFIRMED: every pin has one)', () => {
    for (const pyproject of [
      buildPyproject(model),
      buildPyproject(model, { productionRepo: null }),
      // A bare repo no organisation files names no repository (R44).
      buildPyproject(model, { productionRepo: 'honcho-python-core' }),
    ]) {
      expect(pyproject).not.toContain('project.urls');
      expect(pyproject).not.toContain('fancy-pypi-readme');
      expect(pyproject).not.toContain('dynamic');
    }
  });
});
