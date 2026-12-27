import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { buildClientCoreModel } from '../../test/fixture-model.js';
import {
  goModuleRequirements,
  goModuleSums,
} from '../constants/go-module-requirements.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

describe('GoPackageFilesService (M5b task 466, M18 task 1304): go.mod and go.sum', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);

  it.each([GoSurface.v1, GoSurface.v2])(
    'writes go.mod as task 443 does, with its module, directive and requirements, and go.sum from the constant (%s)',
    async (surface) => {
      const model = await buildClientCoreModel(repositoryRoot, surface);
      const files = await goWriter.write(model, {
        generatorVersion: '0.0.0-test',
        sdkJson: null,
        dependencyReleases: new Map(),
      });
      const goMod = files.find(({ path }) => path === 'go.mod');
      const goSum = files.find(({ path }) => path === 'go.sum');
      const requires = [false, true]
        .map(
          (isIndirect) =>
            `require (\n${goModuleRequirements
              .filter((requirement) => requirement.isIndirect === isIndirect)
              .map(({ path, version }) => `\t${path} ${version}${isIndirect ? ' // indirect' : ''}`)
              .join('\n')}\n)\n`,
        )
        .join('\n');

      expect(goMod?.content).toBe(`module conformance.invalid/acme-go\n\ngo 1.22\n\n${requires}`);
      expect(files.filter(({ path }) => /(^|\/)go\.(mod|sum)$/u.test(path))).toHaveLength(2);
      expect(goSum?.content.split('\n').filter((line) => line !== '')).toHaveLength(
        goModuleSums.reduce((count, { sourceHash }) => count + (sourceHash === null ? 1 : 2), 0),
      );
      expect(goSum?.content).toContain(
        'github.com/tidwall/gjson v1.18.0 h1:FIDeeyB800efLX89e5a8Y0BNH+LOngJyGrIWxG2FKQY=\n',
      );
    },
  );
});
