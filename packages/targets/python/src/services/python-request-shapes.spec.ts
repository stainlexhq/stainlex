import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ModelNamingService, type IMethodModel, type ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildConformanceFixtureModel, buildFixtureModel } from '../../test/fixture-model.js';

import type { IPythonResourceLocation } from '../interfaces/i-python-resource-location.js';
import type { ISurfaceFixture } from '../interfaces/i-surface-fixture.js';
import { anthropicSurface } from '../test-support/python-surface-fixtures.spec-support.js';
import { buildSurfaceModel, readPinnedFile } from '../test-support/python-surface.spec-support.js';
import { PythonApiMdLineService } from './python-api-md-line.service.js';
import {
  createTestResourceFileService,
  createTestTypesServices,
  formatPythonSource,
  formatTypeModule,
  withPythonPackage,
} from './python-fixture.spec-support.js';
import { PythonLayoutService } from './python-layout.service.js';
import { PythonNamingService } from './python-naming.service.js';

const resourceFileService = createTestResourceFileService();
const { modelFileService, paginationFileService, paramsFileService, pythonLayoutService } =
  createTestTypesServices();
const pythonNamingService = new PythonNamingService(new ModelNamingService());
/** An operation shaped like honcho's message lists: optional query parameters beside a body field. */
const queryAndBodyFixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/target-python/query-and-body/', import.meta.url),
);
/** The conformance suite's F19 scenarios. */
const scenarioDirectory = fileURLToPath(
  new URL('../../../../conformance/scenarios/serialisation/', import.meta.url),
);
const apiMdLineService = new PythonApiMdLineService(
  new PythonLayoutService(pythonNamingService),
  pythonNamingService,
);

/**
 * The anthropic parity row's model: the derived compile config the parity proof builds, the full
 * resource tree, with no Python overlay since that config already declares `targets.python`.
 */
const anthropicCompileSurface: ISurfaceFixture = {
  ...anthropicSurface,
  configPath: 'test/parity/anthropic-0.85.0/compile.stainless.yml',
  pythonTargetOverlay: null,
  configInsertions: [],
};

/** The honcho pin (`9be4f056`, Stainless-generated) from its fetched, hash-pinned config. */
const honchoSurface: ISurfaceFixture = {
  ...anthropicSurface,
  name: 'honcho',
  referenceDirectory: 'honcho-python-core-9be4f056',
  configPath: 'test/reference/.cache/honcho-d0fe5dad-openapi.stainless.yml',
  pythonTargetOverlay: null,
  configInsertions: [],
  packageName: 'honcho_core',
};

/**
 * Finds a written resource by its client path, its methods reduced to one.
 *
 * @param model - the SDK model.
 * @param names - the resource's names from the client, such as `['beta', 'skills', 'versions']`.
 * @param methodName - the one method kept.
 * @returns where the resource is written.
 */
function requireResource(
  model: ISdkModel,
  names: readonly string[],
  methodName: string,
): IPythonResourceLocation {
  const location = pythonLayoutService
    .listWrittenResources(model)
    .find((candidate) => candidate.names.join('.') === names.join('.'));
  if (location === undefined) {
    throw new Error(`no resource ${names.join('.')}`);
  }
  const methods = location.resource.methods.filter(({ name }) => name === methodName);
  return { ...location, resource: { ...location.resource, methods } };
}

/**
 * Finds the one method a reduced resource keeps.
 *
 * @param location - the reduced resource.
 * @returns the method.
 */
function requireOnlyMethod(location: IPythonResourceLocation): IMethodModel {
  const [method] = location.resource.methods;
  if (method === undefined) {
    throw new Error(`resource ${location.names.join('.')} has no such method`);
  }
  return method;
}

/**
 * Writes a resource module and lists its lines without their indentation.
 *
 * @param model - the SDK model.
 * @param location - the reduced resource.
 * @returns the formatted module's trimmed lines.
 */
async function writeResourceLines(
  model: ISdkModel,
  location: IPythonResourceLocation,
): Promise<string[]> {
  const file = resourceFileService.buildResourceFile(
    model,
    location,
    modelFileService.mapModelsByName(model),
  );
  return (await formatPythonSource(file)).split('\n').map((line) => line.trim());
}

/**
 * Reads lines of a pinned file without their indentation.
 *
 * @param fixture - the pinned SDK.
 * @param path - the file below `src/<pkg>/`.
 * @param lines - the 1-based line numbers.
 * @returns the lines, trimmed.
 */
function readPinnedLines(
  fixture: ISurfaceFixture,
  path: string,
  lines: readonly number[],
): string[] {
  const pinned = readPinnedFile(fixture, path).split('\n');
  return lines.map((line) => pinned[line - 1]?.trim() ?? '');
}

describe('a keyword path parameter (M7 parity round 1)', () => {
  let anthropic: ISdkModel;
  let honcho: ISdkModel;

  beforeAll(async () => {
    [anthropic, honcho] = await Promise.all([
      buildSurfaceModel(anthropicCompileSurface, false),
      buildSurfaceModel(honchoSurface, false),
    ]);
  });

  it('anthropic-sdk-python-0.90.0: writes skill_id as a required keyword argument, guarded before version and filled into path_template in path order (A resources/beta/skills/versions.py:131-135,166-169,182@40155da)', async () => {
    const location = requireResource(anthropic, ['beta', 'skills', 'versions'], 'retrieve');
    const written = await writeResourceLines(anthropic, location);
    const pinned = readPinnedLines(
      anthropicCompileSurface,
      'resources/beta/skills/versions.py',
      [131, 132, 133, 134, 135, 166, 167, 168, 169, 182],
    );

    expect(written.join('\n')).toContain(pinned.slice(0, 5).join('\n'));
    expect(written.join('\n')).toContain(pinned.slice(5, 9).join('\n'));
    expect(written).toContain(pinned[9]);
  });

  it('anthropic-sdk-python-0.90.0: writes no params module for skill_id beside a header list alone, and lists it after \\* in api.md (A api.md:581@40155da)', () => {
    const location = requireResource(anthropic, ['beta', 'skills', 'versions'], 'retrieve');
    const method = requireOnlyMethod(location);

    expect(
      pythonLayoutService.findParamsTypeName(method, modelFileService.mapModelsByName(anthropic)),
    ).toBeNull();
    expect(
      apiMdLineService.renderMethodLine(
        method,
        { clientPath: 'client.beta.skills.versions', filePath: location.filePath },
        anthropic,
      ),
    ).toContain('>retrieve</a>(version, \\*, skill_id) -> ');
  });

  it('honcho-python-core-9be4f056: writes workspace_id beside sent body fields as H does, guarded first, sent in no body, a required field of the params type (H resources/workspaces/peers/peers.py:71-76,102-105,108-111, types/workspaces/peer_update_params.py:12@9be4f05)', async () => {
    const location = requireResource(honcho, ['workspaces', 'peers'], 'update');
    const written = (await writeResourceLines(honcho, location)).join('\n');
    const pinned = readPinnedLines(
      honchoSurface,
      'resources/workspaces/peers/peers.py',
      [71, 72, 73, 74, 75, 76, 102, 103, 104, 105],
    );
    const params = await formatTypeModule(
      paramsFileService.buildParamsModule(
        requireOnlyMethod(location),
        location.typesDirectory,
        modelFileService.mapModelsByName(honcho),
        honcho.casing,
      ),
    );

    expect(written).toContain(pinned.slice(0, 6).join('\n'));
    expect(written).toContain(pinned.slice(6).join('\n'));
    expect(written).toContain('"configuration": configuration');
    expect(written).not.toContain('"workspace_id": workspace_id');
    expect(params).toContain(
      `    ${readPinnedLines(honchoSurface, 'types/workspaces/peer_update_params.py', [12]).join('')}\n`,
    );
  });

  it('honcho-python-core-9be4f056: lists workspace_id after \\* and before the params link in api.md (H api.md:41@9be4f05)', () => {
    const location = requireResource(honcho, ['workspaces', 'peers'], 'update');

    expect(
      apiMdLineService.renderMethodLine(
        requireOnlyMethod(location),
        { clientPath: 'client.workspaces.peers', filePath: location.filePath },
        honcho,
      ),
    ).toContain('>update</a>(peer_id, \\*, workspace_id, \\*\\*<a href=');
  });
});

describe('a page with fields of no pagination purpose (task 1321)', () => {
  let honcho: ISdkModel;

  beforeAll(async () => {
    honcho = await buildSurfaceModel(honchoSurface, false);
  });

  it('honcho-python-core-9be4f056: writes the page class with total and size as plain optional fields, in config order, as H does (H pagination.py:13-37@9be4f05)', async () => {
    const file = paginationFileService.buildPaginationFile(honcho);
    if (file === null) {
      throw new Error('honcho has a pagination scheme');
    }
    const written = (await formatPythonSource(file)).split('\n');
    const pinned = readPinnedFile(honchoSurface, 'pagination.py').split('\n');

    const writtenClass = written.findIndex((line) => line.startsWith('class SyncPage'));

    expect(written.slice(writtenClass, writtenClass + 25)).toEqual(pinned.slice(12, 37));
    expect(written.join('\n')).toContain('    total: Optional[int] = None\n    items: List[_T]');
  });
});

describe('an inline page item (M7 parity round 1)', () => {
  let anthropic: ISdkModel;

  beforeAll(async () => {
    anthropic = await buildSurfaceModel(anthropicCompileSurface, false);
  });

  it('anthropic-sdk-python-0.90.0: writes the item of beta.skills.list as SkillListResponse in its own module (A types/beta/skill_list_response.py:10@40155da)', async () => {
    const location = requireResource(anthropic, ['beta', 'skills'], 'list');
    const module = modelFileService.buildResponseModule(
      requireOnlyMethod(location),
      location.typesDirectory,
      modelFileService.mapModelsByName(anthropic),
      anthropic.casing,
    );
    if (module === null) {
      throw new Error('the page item is written as a class');
    }

    expect(module.modulePath.join('/')).toBe('types/beta/skill_list_response');
    expect(await formatTypeModule(module)).toContain(
      `${readPinnedLines(anthropicCompileSurface, 'types/beta/skill_list_response.py', [10]).join('')}\n`,
    );
  });

  it('anthropic-sdk-python-0.90.0: pages the item class and links it in api.md as A does (A resources/beta/skills/skills.py:211,255,270, api.md:562@40155da)', async () => {
    const location = requireResource(anthropic, ['beta', 'skills'], 'list');
    const written = await writeResourceLines(anthropic, location);
    const pinnedApiMd = readPinnedFile(anthropicCompileSurface, '../../api.md').split('\n');

    expect(written).toEqual(
      expect.arrayContaining(
        readPinnedLines(
          anthropicCompileSurface,
          'resources/beta/skills/skills.py',
          [211, 255, 270],
        ),
      ),
    );
    expect(
      apiMdLineService.renderMethodLine(
        requireOnlyMethod(location),
        { clientPath: 'client.beta.skills', filePath: location.filePath },
        anthropic,
      ),
    ).toBe(pinnedApiMd[561]);
  });
});

describe('the Python query order in the F19 scenarios (M7 parity round 1)', () => {
  it('f19-acceptance-1-a and -b: sends filter before ids, the order their python divergences expect (O resources/arrival_and_departure.py:88-92@b90fe1f)', async () => {
    const model = withPythonPackage(
      await buildConformanceFixtureModel('serialisation-plain'),
      'conformance',
    );
    const written = (
      await writeResourceLines(model, requireResource(model, ['items'], 'list'))
    ).join('\n');
    const scenarios = ['f19-acceptance-1-a', 'f19-acceptance-1-b'].map((id) =>
      readFileSync(join(scenarioDirectory, `${id}.yml`), 'utf8'),
    );

    expect(written.indexOf('"filter": filter')).toBeGreaterThan(-1);
    expect(written.indexOf('"filter": filter')).toBeLessThan(written.indexOf('"ids": ids'));
    expect(
      scenarios.map((text) => /- target: python[\s\S]*?rawQuery: '([^']+)'/.exec(text)?.[1]),
    ).toEqual(['filter%5Bstatus%5D=open&ids=a%2Cb', 'filter.status=open&ids=a&ids=b']);
  });
});

/**
 * Collapses Python source to compare call shapes whatever the formatter's wrapping: every whitespace
 * run and every trailing comma before a closing bracket removed.
 *
 * @param lines - the source lines.
 * @returns the collapsed text.
 */
function collapsePython(lines: readonly string[]): string {
  return lines
    .join('')
    .replace(/\s+/g, '')
    .replace(/,([)}\]])/g, '$1');
}

describe('query and body parameters together (F22, py-writer-gaps)', () => {
  let shaped: ISdkModel;
  let conformance: ISdkModel;

  beforeAll(async () => {
    [shaped, conformance] = await Promise.all([
      buildFixtureModel(queryAndBodyFixtureDirectory, ['python']),
      buildConformanceFixtureModel('serialisation-plain').then((model) =>
        withPythonPackage(model, 'conformance'),
      ),
    ]);
  });

  it('writes the query arguments, each group sorted, before the body argument that sorts first (H resources/workspaces/sessions/messages.py:457-461@9be4f05)', async () => {
    const written = await writeResourceLines(
      shaped,
      requireResource(shaped, ['messages'], 'search'),
    );

    expect(written.join('\n')).toContain(
      [
        'session_id: str,',
        '*,',
        'page: int | Omit = omit,',
        'reverse: bool | Omit = omit,',
        'size: int | Omit = omit,',
        'filters: Dict[str, object] | Omit = omit,',
      ].join('\n'),
    );
  });

  it('sends the body fields as body= and the query fields as the last request option, both through the one params type (H resources/workspaces/sessions/messages.py:229-243@9be4f05)', async () => {
    const written = await writeResourceLines(
      shaped,
      requireResource(shaped, ['messages'], 'search'),
    );
    const transform = (name: string): string =>
      `${name}({"filters": filters}, message_search_params.MessageSearchParams)`;
    const query = (name: string): string =>
      `${name}({"page": page, "reverse": reverse, "size": size}, message_search_params.MessageSearchParams)`;
    const options =
      'options=make_request_options(extra_headers=extra_headers, extra_query=extra_query, extra_body=extra_body, timeout=timeout,';

    expect(collapsePython(written)).toContain(
      collapsePython([
        `body=${transform('maybe_transform')},`,
        options,
        `query=${query('maybe_transform')},`,
        '),',
        'cast_to=Message,',
        ')',
      ]),
    );
    expect(collapsePython(written)).toContain(
      collapsePython([
        `body=${transform('await async_maybe_transform')},`,
        options,
        `query=${query('await async_maybe_transform')},`,
        '),',
        'cast_to=Message,',
        ')',
      ]),
    );
  });

  it('orders the params TypedDict the same way (H types/workspaces/sessions/message_list_params.py:11-23@9be4f05)', async () => {
    const location = requireResource(shaped, ['messages'], 'search');
    const params = await formatTypeModule(
      paramsFileService.buildParamsModule(
        requireOnlyMethod(location),
        location.typesDirectory,
        modelFileService.mapModelsByName(shaped),
        shaped.casing,
      ),
    );

    expect([...params.matchAll(/^ {4}(\w+): /gm)].map(([, name]) => name)).toEqual([
      'page',
      'reverse',
      'size',
      'filters',
    ]);
  });

  it('serialisation-plain items.tag: the required body field first, then the optional query one; a plain _post, awaited with async_maybe_transform in the async twin', async () => {
    const written = await writeResourceLines(
      conformance,
      requireResource(conformance, ['items'], 'tag'),
    );
    const collapsed = collapsePython(written);
    const call = (prefix: string, transform: string): string =>
      collapsePython([
        `return ${prefix}self._post(`,
        'path_template("/items/{item_id}/tags", item_id=item_id),',
        `body=${transform}({"label": label}, item_tag_params.ItemTagParams),`,
        'options=make_request_options(',
        'extra_headers=extra_headers, extra_query=extra_query, extra_body=extra_body, timeout=timeout,',
        `query=${transform}({"source": source}, item_tag_params.ItemTagParams),`,
        '),',
        'cast_to=Item,',
        ')',
      ]);

    expect(written.join('\n')).toContain(['label: str,', 'source: str | Omit = omit,'].join('\n'));
    expect(collapsed).toContain(call('', 'maybe_transform'));
    expect(collapsed).toContain(call('await ', 'await async_maybe_transform'));
  });
});
