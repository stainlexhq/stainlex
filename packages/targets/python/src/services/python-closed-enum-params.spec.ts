import type { ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { anthropicSurface } from '../test-support/python-surface-fixtures.spec-support.js';
import { buildSurfaceModel, readPinnedFile } from '../test-support/python-surface.spec-support.js';
import { createTestTypesServices, formatTypeModule } from './python-fixture.spec-support.js';

const { modelFileService, paramsFileService, pythonLayoutService } = createTestTypesServices();

/** A's closed-enum models that both a response and a request use, as the derived config declares them. */
const closedEnumModules = [
  'bash_code_execution_tool_result_error_code',
  'code_execution_tool_result_error_code',
  'text_editor_code_execution_tool_result_error_code',
  'tool_search_tool_result_error_code',
  'web_fetch_tool_result_error_code',
  'web_search_tool_result_error_code',
] as const;

describe('task 481: a closed enum both sides use has no params twin (A @40155da)', () => {
  let anthropic: ISdkModel;

  beforeAll(async () => {
    anthropic = await buildSurfaceModel(anthropicSurface, false);
  }, 60_000);

  it.each(closedEnumModules)(
    'A has types/%s.py, a Literal alias, and no _param twin of it',
    (moduleName) => {
      expect(readPinnedFile(anthropicSurface, `types/${moduleName}.py`)).toMatch(
        /TypeAlias = Literal\[/,
      );
      expect(() => readPinnedFile(anthropicSurface, `types/${moduleName}_param.py`)).toThrow();
    },
  );

  it.each(closedEnumModules)('writes types/%s and no params twin of it', (moduleName) => {
    const modulePaths = modelFileService
      .buildModelModules(anthropic)
      .map(({ modulePath }) => modulePath.join('/'));

    expect(modulePaths).toContain(`types/${moduleName}`);
    expect(modulePaths).not.toContain(`types/${moduleName}_param`);
  });

  it('a params module imports the model itself (A types/web_search_tool_request_error_param.py:7,13@40155da)', async () => {
    const pinned = readPinnedFile(anthropicSurface, 'types/web_search_tool_request_error_param.py');
    const importLine =
      'from .web_search_tool_result_error_code import WebSearchToolResultErrorCode';
    const resources = pythonLayoutService.listWrittenResources(anthropic);
    const modules = paramsFileService.buildParamsModules(resources, {
      modelsByName: modelFileService.mapModelsByName(anthropic),
      casing: anthropic.casing,
      sortsRequestFields: true,
    });
    const create = modules.find(
      ({ modulePath }) => modulePath.join('/') === 'types/message_create_params',
    );
    const written = create === undefined ? '' : await formatTypeModule(create);

    expect(pinned.split('\n')[6]).toBe(importLine);
    expect(pinned.split('\n')[12]).toBe('    error_code: Required[WebSearchToolResultErrorCode]');
    expect(written).toContain(importLine);
    expect(written).not.toContain('WebSearchToolResultErrorCodeParam');
  });
});
