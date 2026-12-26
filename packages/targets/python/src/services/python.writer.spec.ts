import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type ISdkModel, ParameterLocation } from '@stainlex/sdk-model';
import { type IOutputFile, UnwritableSdkModelException } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createTestPythonModule, skeletonFixtureDirectory } from './python-fixture.spec-support.js';

/** Declared models whose schema is another declared model; `PrimaryCard`, nullable, is a response. */
const modelAliasesFixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/sdk-model/model-aliases/', import.meta.url),
);
/** The conformance fixture whose schemes the pagination specs write. */
const paginationFixtureDirectory = fileURLToPath(
  new URL('../../../../conformance/fixtures/pagination/', import.meta.url),
);

/** The generator version the specs stamp, so the bytes do not move with stainlex's own version. */
const generatorVersion = '0.0.0-spec';

/**
 * SHA-256 of the skeleton fixture's whole output (each path, a NUL, its content, a NUL, `x` when it is executable, a NUL, in
 * path order). A change to it is a change to the generated SDK: review the output, then re-pin.
 */
const pinnedOutputSha256 = '70065a264a069cb04aa4367ba5dffcc343089fbc59c92e6a1325b269c10a4af8';

/** Hashes a file list as `pinnedOutputSha256` describes. */
function hashOutput(files: readonly IOutputFile[]): string {
  const hash = createHash('sha256');
  for (const { path, content, isExecutable } of [...files].sort((first, second) =>
    first.path < second.path ? -1 : 1,
  )) {
    hash.update(`${path}\0${content}\0${isExecutable === true ? 'x' : ''}\0`);
  }
  return hash.digest('hex');
}

/** Finds one written file by path. */
function requireFile(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`no ${path} in the output`);
  }
  return file.content;
}

describe('PythonWriter', () => {
  const { pythonWriter } = createTestPythonModule();
  let model: ISdkModel;
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    model = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
    files = await pythonWriter.write(model, {
      generatorVersion,
      sdkJson: null,
      dependencyReleases: new Map(),
    });
  });

  it('answers to the python target, with the PascalCase keywords reserved, checked by pyright, mypy and pytest', () => {
    expect(pythonWriter.target).toBe('python');
    expect(pythonWriter.reservedTypeNames).toEqual(['False', 'None', 'True']);
    expect(
      pythonWriter.checkCommands.map(({ step, command, toolchain, args }) => [
        step,
        command,
        toolchain,
        ...args,
      ]),
    ).toEqual([
      ['lint', 'pyright', 'pyright'],
      ['lint', 'mypy', 'python', '-m', 'mypy', '.'],
      ['test', 'pytest', 'python', '-m', 'pytest'],
    ]);
  });

  it('finds nothing to refuse in the skeleton fixture, and raises no finding (task 432)', () => {
    const { shapes, warnings } = pythonWriter.inspect(model);

    expect(shapes).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('writes the pyproject, the generated modules and the runtime core', () => {
    expect(files.map(({ path }) => path).sort()).toEqual([
      '.github/workflows/ci.yml',
      '.python-version',
      '.stainlex/surface-positions.json',
      'Brewfile',
      'noxfile.py',
      'pyproject.toml',
      'requirements-dev.lock',
      'scripts/bootstrap',
      'scripts/format',
      'scripts/lint',
      'scripts/mock',
      'scripts/test',
      'scripts/utils/ruffen-docs.py',
      'src/acme/__init__.py',
      'src/acme/_base_client.py',
      'src/acme/_client.py',
      'src/acme/_compat.py',
      'src/acme/_constants.py',
      'src/acme/_exceptions.py',
      'src/acme/_files.py',
      'src/acme/_models.py',
      'src/acme/_qs.py',
      'src/acme/_resource.py',
      'src/acme/_response.py',
      'src/acme/_streaming.py',
      'src/acme/_types.py',
      'src/acme/_utils/__init__.py',
      'src/acme/_utils/_compat.py',
      'src/acme/_utils/_datetime_parse.py',
      'src/acme/_utils/_json.py',
      'src/acme/_utils/_logs.py',
      'src/acme/_utils/_path.py',
      'src/acme/_utils/_proxy.py',
      'src/acme/_utils/_reflection.py',
      'src/acme/_utils/_resources_proxy.py',
      'src/acme/_utils/_streams.py',
      'src/acme/_utils/_sync.py',
      'src/acme/_utils/_transform.py',
      'src/acme/_utils/_typing.py',
      'src/acme/_utils/_utils.py',
      'src/acme/_version.py',
      'src/acme/py.typed',
      'src/acme/resources/__init__.py',
      'src/acme/resources/cards.py',
      'src/acme/types/__init__.py',
      'src/acme/types/card.py',
      'tests/__init__.py',
      'tests/api_resources/__init__.py',
      'tests/api_resources/test_cards.py',
      'tests/conftest.py',
      'tests/test_client.py',
      'tests/utils.py',
    ]);
  });

  it('heads every generated module with the banner, and leaves the runtime core and pyproject bare', () => {
    const banner = `# File generated from our OpenAPI spec by stainlex ${generatorVersion}.\n\n`;
    for (const path of [
      'src/acme/_client.py',
      'src/acme/_exceptions.py',
      'src/acme/types/card.py',
    ]) {
      expect(requireFile(files, path).startsWith(banner), path).toBe(true);
    }
    for (const path of [
      'src/acme/_base_client.py',
      'src/acme/_models.py',
      'src/acme/_response.py',
      'src/acme/_streaming.py',
      'pyproject.toml',
    ]) {
      expect(requireFile(files, path), path).not.toContain('File generated');
    }
  });

  it('writes the client: the env read, the error, the fallback URL, the resource and bearer auth', () => {
    const client = requireFile(files, 'src/acme/_client.py');

    expect(client).toContain('class Acme(SyncAPIClient):');
    expect(client).toContain('api_key = os.environ.get("ACME_API_KEY")');
    expect(client).toContain('raise AcmeError(');
    expect(client).toContain('base_url = "https://production.conformance.invalid"');
    expect(client).toContain('def cards(self) -> CardsResource:');
    expect(client).toContain('return {"Authorization": f"Bearer {api_key}"}');
    expect(client.endsWith('\nClient = Acme\n\nAsyncClient = AsyncAcme\n')).toBe(true);
  });

  it('writes the resource method and the model', () => {
    const cards = requireFile(files, 'src/acme/resources/cards.py');
    expect(cards).toContain(
      'return self._get(\n            path_template("/cards/{card_id}", card_id=card_id),',
    );
    expect(cards).toContain('class AsyncCardsResource(AsyncAPIResource):');
    // The response wrappers ship now that the runtime has `_response.py` (task 407).
    expect(cards).toContain('class CardsResourceWithRawResponse:');
    expect(cards).toContain(
      'def with_streaming_response(self) -> CardsResourceWithStreamingResponse:',
    );
    expect(requireFile(files, 'src/acme/resources/__init__.py')).toContain(
      '"AsyncCardsResourceWithStreamingResponse"',
    );
    expect(requireFile(files, 'src/acme/types/card.py')).toContain(
      'class Card(BaseModel):\n    id: str\n\n    name: Optional[str] = None\n',
    );
    expect(requireFile(files, 'pyproject.toml')).toContain('requires-python = ">= 3.9"\n');
  });

  it('writes the internal header names, then the model timeout and retry policy, into the constants', () => {
    expect(requireFile(files, 'src/acme/_constants.py')).toContain(
      'import httpx\n\nRAW_RESPONSE_HEADER = "X-Stainless-Raw-Response"\nOVERRIDE_CAST_TO_HEADER = "____stainless_override_cast_to"\n',
    );
    expect(requireFile(files, 'src/acme/_constants.py')).toContain(
      '# default timeout is 1 minute\nDEFAULT_TIMEOUT = httpx.Timeout(timeout=60, connect=5.0)\nDEFAULT_MAX_RETRIES = 2\nDEFAULT_CONNECTION_LIMITS = httpx.Limits(max_connections=100, max_keepalive_connections=20)\nINITIAL_RETRY_DELAY = 0.5\nMAX_RETRY_DELAY = 8.0\n',
    );
  });

  it('ships the stream runtime filled for the default handler and without the JSON Lines decoder', () => {
    const response = requireFile(files, 'src/acme/_response.py');

    expect(requireFile(files, 'src/acme/_streaming.py')).toContain(
      'for sse in iterator:\n                yield process_data(data=sse.json(), cast_to=cast_to, response=response)\n',
    );
    expect(response).toContain('class StreamAlreadyConsumed(AcmeError):');
    expect(response).toContain('`from acme import BaseModel`');
    expect(response).not.toContain('JSONLDecoder');
    expect(files.some(({ content }) => content.includes('@stainlex-slot'))).toBe(false);
  });

  it('declares distro, which the base client imports, and the aiohttp extra its aiohttp client names', () => {
    const pyproject = requireFile(files, 'pyproject.toml');

    expect(pyproject).toContain('    "distro>=1.7.0, <2",\n    "sniffio",\n]');
    expect(pyproject).toContain(
      '[project.optional-dependencies]\naiohttp = ["aiohttp", "httpx_aiohttp>=0.1.9"]\n',
    );
  });

  it('writes the tooling files, and requirements-dev.lock as the only lock file (task 1353)', () => {
    expect(requireFile(files, 'Brewfile')).toBe('brew "rye"\n\n');
    expect(requireFile(files, '.python-version')).toBe('3.9.18\n');
    expect(requireFile(files, 'noxfile.py')).toContain('name="test-pydantic-v1"');
    expect(files.filter(({ path }) => path.endsWith('.lock')).map(({ path }) => path)).toEqual([
      'requirements-dev.lock',
    ]);
  });

  it('is deterministic and snapshot-stable: two runs give the pinned bytes, LF only', async () => {
    const secondRun = await createTestPythonModule().pythonWriter.write(model, {
      generatorVersion,
      sdkJson: null,
      dependencyReleases: new Map(),
    });

    expect(hashOutput(secondRun)).toBe(hashOutput(files));
    expect(files.some(({ content }) => content.includes('\r'))).toBe(false);
    expect(hashOutput(files)).toBe(pinnedOutputSha256);
  });

  describe('with pagination schemes', () => {
    let schemeModel: ISdkModel;

    beforeAll(async () => {
      schemeModel = await buildFixtureModel(paginationFixtureDirectory, ['python']);
    });

    /** The skeleton model holding the named schemes of the conformance `pagination` fixture. */
    function withSchemes(...names: string[]): ISdkModel {
      return {
        ...model,
        paginationSchemes: schemeModel.paginationSchemes.filter(({ name }) => names.includes(name)),
      };
    }

    it('writes pagination.py, headed as a generated module, for a scheme an observed page covers', async () => {
      const written = await pythonWriter.write(withSchemes('cursor_page'), {
        generatorVersion,
        sdkJson: null,
        dependencyReleases: new Map(),
      });
      const page = requireFile(written, 'src/acme/pagination.py');

      expect(
        page.startsWith(`# File generated from our OpenAPI spec by stainlex ${generatorVersion}.

`),
      ).toBe(true);
      expect(page).toContain('class SyncCursorPage(BaseSyncPage[_T], BasePage[_T], Generic[_T]):');
      expect(page).not.toContain('Provenance');
      expect(files.some(({ path }) => path.endsWith('pagination.py'))).toBe(false);
    });

    it('refuses a scheme no observed page covers at its config key, and writes nothing for it', async () => {
      const covered = withSchemes('cursor_page', 'offset_page');
      const refused = {
        ...covered,
        paginationSchemes: covered.paginationSchemes.map((scheme) =>
          scheme.name === 'offset_page'
            ? { ...scheme, paramLocation: ParameterLocation.body }
            : scheme,
        ),
      };
      const { shapes } = pythonWriter.inspect(refused);

      expect(shapes.map(({ configKeyPath, description }) => [configKeyPath, description])).toEqual([
        ['pagination[1]', 'pagination scheme offset_page: an offset sent in the body'],
      ]);
      await expect(
        pythonWriter.write(refused, {
          generatorVersion,
          sdkJson: null,
          dependencyReleases: new Map(),
        }),
      ).rejects.toBeInstanceOf(UnwritableSdkModelException);
    });
  });

  it('parity round 5 fix round 1: a nullable component used as a method response still builds', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'stainlex-python-aliases-'));
    try {
      copyFileSync(
        join(modelAliasesFixtureDirectory, 'openapi.yml'),
        join(directory, 'openapi.yml'),
      );
      const config = readFileSync(join(modelAliasesFixtureDirectory, 'stainless.yml'), 'utf8');
      writeFileSync(
        join(directory, 'stainless.yml'),
        config.replace('targets:\n', 'targets:\n  python: { package_name: aliases }\n'),
      );
      const aliasModel = await buildFixtureModel(directory, ['python']);

      expect(pythonWriter.inspect(aliasModel).shapes).toEqual([]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('refuses to write a model with a shape inspect lists, as an internal guard', async () => {
    const withoutPackage: ISdkModel = { ...model, pythonTarget: { target: 'python' } };

    await expect(
      pythonWriter.write(withoutPackage, {
        generatorVersion,
        sdkJson: null,
        dependencyReleases: new Map(),
      }),
    ).rejects.toBeInstanceOf(UnwritableSdkModelException);
  });
});
