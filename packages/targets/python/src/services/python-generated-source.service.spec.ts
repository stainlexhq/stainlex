import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import type { IGeneratedDeclaration } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { buildPetstoreModel } from '../test-support/python-petstore.spec-support.js';
import { PythonGeneratedSourceService } from './python-generated-source.service.js';
import { PythonLayoutService } from './python-layout.service.js';
import { PythonNamingService } from './python-naming.service.js';

/** Builds a class declared in one module. */
const declare = (name: string, scope: string): IGeneratedDeclaration => ({
  name,
  scope,
  text: `class ${name}`,
  heritage: [],
  members: [],
  type: null,
  constants: [],
});

/** Builds one module with one class per name. */
const buildModule = (
  path: string,
  names: readonly string[],
): readonly [string, Map<string, IGeneratedDeclaration>] => [
  path,
  new Map(names.map((name) => [name, declare(name, path)])),
];

/** Builds the service over the modules. */
function createService(
  model: ISdkModel,
  declarations: ReadonlyMap<string, ReadonlyMap<string, IGeneratedDeclaration>>,
): PythonGeneratedSourceService {
  const pythonNamingService = new PythonNamingService(new ModelNamingService());
  return new PythonGeneratedSourceService(
    { model, locations: [], files: [] },
    { declarations, importedNames: new Map(), methods: new Map() },
    new PythonLayoutService(pythonNamingService),
    pythonNamingService,
  );
}

describe('PythonGeneratedSourceService (M20 task 1570)', () => {
  let model: ISdkModel;

  beforeAll(async () => {
    model = await buildPetstoreModel();
  });

  it('looks in the scope, then the named module, then the first module that has the class', () => {
    const service = createService(
      model,
      new Map([
        buildModule('src/acme/types/account.py', ['Account', 'Owner']),
        buildModule('src/acme/types/card.py', ['Card', 'Owner']),
      ]),
    );

    expect(service.findDeclaration('Owner', 'src/acme/types/card.py')?.scope).toContain('card.py');
    expect(service.findDeclaration('card.Owner', '')?.scope).toContain('card.py');
    expect(service.findDeclaration('Owner', '')?.scope).toContain('account.py');
    expect(service.findDeclaration('card.Account', '')?.scope).toContain('account.py');
    expect(service.findDeclaration('Optional', 'src/acme/types/card.py')).toBeNull();
  });

  it('reads one module at most for a name that no module declares, however many there are', () => {
    const modules = Array.from({ length: 200 }, (_, index) =>
      buildModule(`src/acme/types/model_${String(index)}.py`, [`Model${String(index)}`]),
    );
    const service = createService(model, new Map(modules));
    const reads = modules.map(([, file]) => [vi.spyOn(file, 'get'), vi.spyOn(file, 'has')]).flat();

    expect(service.findDeclaration('Optional', 'src/acme/types/model_7.py')).toBeNull();

    expect(reads.reduce((count, read) => count + read.mock.calls.length, 0)).toBeLessThanOrEqual(2);
  });
});
