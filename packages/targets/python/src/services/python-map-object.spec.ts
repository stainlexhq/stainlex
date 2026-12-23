import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ModelWireUse, type ISdkModel } from '@stainlex/sdk-model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { applySchemaPropertyOrder } from '../constants/schema-property-order.constant.js';
import { PythonTypeSide } from '../enums/python-type-side.enum.js';
import { repositoryRoot } from '../test-support/python-surface.spec-support.js';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { createTestTypesServices, formatTypeModule } from './python-fixture.spec-support.js';

const { modelFileService } = createTestTypesServices();

/** The vendored Honcho spec and Stainless config (M18 fixtures). */
const honchoDirectory = join(repositoryRoot, 'test', 'fixtures', 'openapi', 'honcho');

/** H `types/deriver_status.py` at `9be4f056`, when the pinned source is cached (`pnpm reference:fetch`). */
const pinnedDeriverStatus = join(
  repositoryRoot,
  'test',
  'reference',
  '.cache',
  'honcho-python-core-9be4f056-source',
  'src',
  'honcho_core',
  'types',
  'deriver_status.py',
);

/** The class and its map, as H writes them (H `types/deriver_status.py:7-40@9be4f056`). */
const pinnedTail = [
  '__all__ = ["DeriverStatus", "Sessions"]',
  'class Sessions(BaseModel):',
  'class DeriverStatus(BaseModel):',
  '    sessions: Optional[Dict[str, Sessions]] = None',
];

/**
 * Builds the Honcho `DeriverStatus` model module's text.
 *
 * @param honcho - the Honcho SDK model.
 * @returns the formatted module.
 */
async function writeDeriverStatus(honcho: ISdkModel): Promise<string> {
  const modelsByName = modelFileService.mapModelsByName(applySchemaPropertyOrder(honcho));
  const definition = modelsByName.get('DeriverStatus');
  if (definition === undefined) {
    throw new Error('Honcho declares DeriverStatus');
  }
  const module = modelFileService.buildModelModule(
    { ...definition, wireUse: ModelWireUse.response },
    { modelsByName, casing: honcho.casing, sortsRequestFields: true },
    PythonTypeSide.model,
  );
  return formatTypeModule(module);
}

describe('an object inside a map (M18 task 1325, H-16 (a))', () => {
  let directory: string;
  let written: string;

  beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), 'stainlex-honcho-'));
    copyFileSync(join(honchoDirectory, 'openapi.json'), join(directory, 'openapi.yml'));
    copyFileSync(join(honchoDirectory, 'stainless.yml'), join(directory, 'stainless.yml'));
    written = await writeDeriverStatus(await buildFixtureModel(directory, ['python']));
  }, 120_000);

  afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('honcho-python-core-9be4f056: types.DeriverStatus#sessions: names the object of the map after the property, as H does (H types/deriver_status.py:7-40@9be4f056)', () => {
    for (const line of pinnedTail) {
      expect(written).toContain(line);
    }
    expect(written.indexOf('class Sessions(')).toBeLessThan(
      written.indexOf('class DeriverStatus('),
    );
  });

  /**
   * Compares the class names, `__all__`, the class order, the map's field (task 1325) and, since task
   * 1329, the full member order of each class: H sorts a model's properties (required first,
   * alphabetical, `id` first), as the writer does unless `settings.sort_schema_properties: false`
   * (`applySchemaPropertyOrder`).
   */
  it.skipIf(!existsSync(pinnedDeriverStatus))(
    'honcho-python-core-9be4f056: types.DeriverStatus has the classes, __all__, class order, map field and member order of H types/deriver_status.py (H types/deriver_status.py:7-40@9be4f056)',
    () => {
      const pinned = readFileSync(pinnedDeriverStatus, 'utf8');
      const readClassNames = (text: string): string[] =>
        [...text.matchAll(/^class (\w+)\(/gm)].map(([, name]) => name ?? '');
      const readAll = (text: string): string | undefined => /^__all__ = .*$/m.exec(text)?.[0];
      const mapField = '    sessions: Optional[Dict[str, Sessions]] = None';
      const readMembers = (text: string): string[] =>
        [...text.matchAll(/^(?:class (\w+)\(| {4}(\w+):)/gm)].map(
          ([, className, field]) => className ?? field ?? '',
        );

      expect(readClassNames(written)).toEqual(readClassNames(pinned));
      expect(readAll(written)).toBe(readAll(pinned));
      expect(pinned).toContain(mapField);
      expect(written).toContain(mapField);
      expect(readMembers(written)).toEqual(readMembers(pinned));
    },
  );
});
