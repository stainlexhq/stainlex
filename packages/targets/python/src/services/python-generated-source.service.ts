import type { IModelDefinition } from '@stainlex/sdk-model';
import type {
  IGeneratedDeclaration,
  IGeneratedMethod,
  IGeneratedSource,
  ILocatedResourceMethod,
} from '@stainlex/writer-kit';

import type { IPythonDeclarationSource } from '../interfaces/i-python-declaration-source.js';
import type { IPythonSourceIndex } from '../interfaces/i-python-source-index.js';
import type { PythonLayoutService } from './python-layout.service.js';
import type { PythonNamingService } from './python-naming.service.js';

/**
 * Looks the SDK model's methods and models up in one SDK's Python source (F45, M20 task 1570).
 *
 * @remarks
 * One per build, over the modules of `PythonWriter.buildDeclarationSource`. An inline object's class
 * is named in its module only (`Owner` in `account.py`), so a name is looked for in the module that
 * writes it, then in the module it is written with (`account_create_params.AccountCreateParams…`),
 * then in every module.
 */
export class PythonGeneratedSourceService implements IGeneratedSource {
  /** Each module's files, by the module's name, in the order they are written. */
  private readonly filesByModule = new Map<
    string,
    ReadonlyArray<ReadonlyMap<string, IGeneratedDeclaration>>
  >();

  /** The first declaration of each class in any module, so a name no module declares costs one lookup. */
  private readonly firstByClass = new Map<string, IGeneratedDeclaration>();

  /**
   * @param source - the modules, and the model and resources they are written from.
   * @param index - the declarations read from the modules.
   * @param pythonLayoutService - names a resource's class and a model's params twin.
   * @param pythonNamingService - names a method as the writer does.
   */
  constructor(
    private readonly source: IPythonDeclarationSource,
    private readonly index: IPythonSourceIndex,
    private readonly pythonLayoutService: PythonLayoutService,
    private readonly pythonNamingService: PythonNamingService,
  ) {
    for (const [path, file] of index.declarations) {
      const moduleName = /\/([^/]+)\.py$/u.exec(path)?.[1];
      if (moduleName !== undefined) {
        this.filesByModule.set(moduleName, [...(this.filesByModule.get(moduleName) ?? []), file]);
      }
      for (const [className, declaration] of file) {
        if (!this.firstByClass.has(className)) {
          this.firstByClass.set(className, declaration);
        }
      }
    }
  }

  /** {@inheritDoc IGeneratedSource.findMethod} */
  findMethod({ resourcePath, method }: ILocatedResourceMethod): IGeneratedMethod | null {
    const { model, locations } = this.source;
    const location = locations.find(({ names }) => names.join('.') === resourcePath.join('.'));
    if (location === undefined) {
      return null;
    }
    const className = this.pythonLayoutService.toResourceClassName(
      location.names.at(-1) ?? '',
      model.casing,
    );
    const name = this.pythonNamingService.toMemberName(method.name);
    return this.index.methods.get(location.filePath)?.get(`${className}.${name}`) ?? null;
  }

  /** {@inheritDoc IGeneratedSource.listModelForms} */
  listModelForms(definition: IModelDefinition): readonly IGeneratedDeclaration[] {
    const written = this.source.model.models.find(
      ({ configKeyPath, specPointer, resourcePath }) =>
        configKeyPath === definition.configKeyPath &&
        specPointer === definition.specPointer &&
        resourcePath.join('.') === definition.resourcePath.join('.'),
    );
    if (written === undefined) {
      return [];
    }
    const twinName = this.pythonLayoutService.hasParamTwin(written)
      ? [this.pythonLayoutService.toParamTwinTypeName(written)]
      : [];
    return [written.name, ...twinName].flatMap((name) => this.findDeclaration(name, '') ?? []);
  }

  /** {@inheritDoc IGeneratedSource.findDeclaration} */
  findDeclaration(name: string, scope: string): IGeneratedDeclaration | null {
    const segments = this.toQualifiedName(name, scope).split('.');
    const className = segments.at(-1) ?? name;
    const moduleName = segments.at(-2);
    const files =
      moduleName === undefined
        ? [this.index.declarations.get(scope)]
        : (this.filesByModule.get(moduleName) ?? []);
    const declared = files.find((file) => file?.has(className) === true)?.get(className);
    return declared ?? this.firstByClass.get(className) ?? null;
  }

  /** The class a module's name stands for: `status.Status` for one it imports as `StatusModel`, else itself. */
  private toQualifiedName(name: string, scope: string): string {
    return this.index.importedNames.get(scope)?.get(name) ?? name;
  }
}
