import {
  type INamingOverrideModel,
  type IParameterModel,
  type ISdkModel,
  ParameterLocation,
} from '@stainlex/sdk-model';
import { type IOutputFile, ModelRenameService } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createTestPythonModule, skeletonFixtureDirectory } from './python-fixture.spec-support.js';

const generatorVersion = '0.0.0-spec';

/** The skeleton fixture's one model, `Card`, given overrides. */
function withCardOverrides(model: ISdkModel, overrides: INamingOverrideModel[]): ISdkModel {
  return {
    ...model,
    models: model.models.map((definition) => ({ ...definition, namingOverrides: overrides })),
  };
}

/** Finds one written file by path. */
function requireFile(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`no ${path} in the output`);
  }
  return file.content;
}

describe('PythonNamingOverrideService and the model naming overrides (task 479)', () => {
  const { pythonWriter } = createTestPythonModule();
  let model: ISdkModel;

  /** The descriptions of the shapes the writer refuses a model for. */
  function describeShapes(refused: ISdkModel): string[] {
    return pythonWriter.inspect(refused).shapes.map(({ description }) => description);
  }

  beforeAll(async () => {
    model = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
  });

  it('writes a model renamed by a python type_name under the new class, module and export, and names it at every use (A types/__init__.py:143, types/raw_content_block_start_event.py:42@40155da)', async () => {
    const renamed = withCardOverrides(model, [
      { target: 'python', category: 'type_name', name: 'raw_card' },
    ]);

    expect(pythonWriter.inspect(renamed).shapes).toEqual([]);
    const files = await pythonWriter.write(renamed, {
      generatorVersion,
      sdkJson: null,
      dependencyReleases: new Map(),
    });

    expect(requireFile(files, 'src/acme/types/raw_card.py')).toContain('class RawCard(BaseModel):');
    expect(files.some(({ path }) => path === 'src/acme/types/card.py')).toBe(false);
    expect(requireFile(files, 'src/acme/types/__init__.py')).toContain(
      'from .raw_card import RawCard as RawCard',
    );
    expect(requireFile(files, 'src/acme/resources/cards.py')).toContain('RawCard');
    expect(requireFile(files, 'src/acme/resources/cards.py')).not.toMatch(/\bCard\b/);
  });

  it('changes nothing for another language, whose entries are only carried (A: the go model_name entries, D31)', async () => {
    const carried = withCardOverrides(model, [
      { target: 'go', category: 'model_name', name: 'GoCard' },
      { target: 'typescript', category: 'type_name', name: 'TsCard' },
    ]);

    expect(pythonWriter.inspect(carried).shapes).toEqual([]);
    expect(
      await pythonWriter.write(carried, {
        generatorVersion,
        sdkJson: null,
        dependencyReleases: new Map(),
      }),
    ).toEqual(
      await pythonWriter.write(model, {
        generatorVersion,
        sdkJson: null,
        dependencyReleases: new Map(),
      }),
    );
  });

  it('refuses a python override of another category, which no pinned SDK shows (UNCONFIRMED)', () => {
    const refused = withCardOverrides(model, [
      { target: 'python', category: 'model_name', name: 'RawCard' },
    ]);

    expect(pythonWriter.inspect(refused).shapes.map(({ description }) => description)).toEqual([
      'model Card: a python naming override of category model_name, which no pinned SDK shows',
    ]);
  });

  it('refuses a type_name that casts to a Python keyword, through the model name check', () => {
    const refused = withCardOverrides(model, [
      { target: 'python', category: 'type_name', name: 'none' },
    ]);

    expect(pythonWriter.inspect(refused).shapes.map(({ description }) => description)).toEqual([
      'model None: a Python keyword, whose renaming rule is UNCONFIRMED',
    ]);
  });

  it('refuses a type_name that is no class identifier, through the model name check', () => {
    const refused = withCardOverrides(model, [
      { target: 'python', category: 'type_name', name: '9lives' },
    ]);

    expect(pythonWriter.inspect(refused).shapes.map(({ description }) => description)).toEqual([
      'model 9lives: the type name 9lives, which is no Python class identifier',
    ]);
  });

  it('refuses a type_name that is a name the generated modules import, through the imported-name check', () => {
    const refused = withCardOverrides(model, [
      { target: 'python', category: 'type_name', name: 'base_model' },
    ]);

    expect(pythonWriter.inspect(refused).shapes.map(({ description }) => description)).toEqual([
      'model BaseModel: the name BaseModel, which the generated modules import',
    ]);
  });

  describe('a rename onto a name another model has', () => {
    /** The skeleton model with a second model, `Widget`, beside `Card`. */
    function withWidget(overrides: INamingOverrideModel[], target: 'Card' | 'Widget'): ISdkModel {
      const [card] = model.models;
      if (card === undefined) {
        throw new Error('no model Card');
      }
      return {
        ...model,
        models: [
          { ...card, namingOverrides: target === 'Card' ? overrides : [] },
          { ...card, name: 'Widget', namingOverrides: target === 'Widget' ? overrides : [] },
        ],
      };
    }

    it('refuses renaming Card onto Widget, and Widget onto Card, rather than dropping one', () => {
      const toWidget = withWidget(
        [{ target: 'python', category: 'type_name', name: 'widget' }],
        'Card',
      );
      const toCard = withWidget(
        [{ target: 'python', category: 'type_name', name: 'card' }],
        'Widget',
      );

      // The second model listed is the one refused, named as renamed: Widget when Card takes its
      // name, Card when Widget takes Card's.
      expect(describeShapes(toWidget)).toEqual([
        'model Widget: a module name another model has (Python/DuplicateDeclaration)',
      ]);
      expect(describeShapes(toCard)).toEqual([
        'model Card: a module name another model has (Python/DuplicateDeclaration)',
      ]);
    });

    it('refuses two models renamed onto one name', () => {
      const [card] = model.models;
      if (card === undefined) {
        throw new Error('no model Card');
      }
      const override: INamingOverrideModel = {
        target: 'python',
        category: 'type_name',
        name: 'shared_name',
      };
      const renamed = {
        ...model,
        models: [
          { ...card, namingOverrides: [override] },
          { ...card, name: 'Widget', namingOverrides: [override] },
        ],
      };

      expect(describeShapes(renamed)).toEqual([
        'model SharedName: a module name another model has (Python/DuplicateDeclaration)',
      ]);
    });
  });

  describe("a model named for a method's params module", () => {
    /** The skeleton's `cards.retrieve` with a query parameter, so it writes `CardRetrieveParams`. */
    function withParams(namingOverrides: INamingOverrideModel[] = []): ISdkModel {
      const [cards] = model.resources;
      const [retrieve] = cards?.methods ?? [];
      const [cardId] = retrieve?.parameters ?? [];
      if (cards === undefined || retrieve === undefined || cardId === undefined) {
        throw new Error('the skeleton has cards.retrieve with a parameter');
      }
      const trace: IParameterModel = {
        ...cardId,
        name: 'trace',
        wireName: 'trace',
        location: ParameterLocation.query,
        isPositional: false,
      };
      const method = {
        ...retrieve,
        parameters: [cardId, trace],
        paramsTypeName: 'CardRetrieveParams',
      };
      return {
        ...model,
        resources: [{ ...cards, methods: [method] }],
        models: model.models.map((definition) => ({ ...definition, namingOverrides })),
      };
    }

    it('writes the params module of a method beside a model of another name', () => {
      expect(describeShapes(withParams())).toEqual([]);
    });

    it('refuses a type_name that renames a model onto the params class name', () => {
      const renamed = withParams([
        { target: 'python', category: 'type_name', name: 'card_retrieve_params' },
      ]);

      expect(describeShapes(renamed)).toEqual([
        "model CardRetrieveParams: a module name a method's params has (Python/DuplicateDeclaration)",
      ]);
      expect(pythonWriter.inspect(renamed).warnings.map(({ code }) => code)).toEqual([
        'Python/DuplicateDeclaration',
      ]);
    });

    it('refuses a spec schema that already has the params class name', () => {
      // Named so by the spec, not by an override: renamed everywhere, as the normaliser names it.
      const specNamed = new ModelRenameService().renameModels(
        withParams(),
        new Map([['Card', 'CardRetrieveParams']]),
      );

      expect(describeShapes(specNamed)).toEqual([
        "model CardRetrieveParams: a module name a method's params has (Python/DuplicateDeclaration)",
      ]);
    });
  });
});
