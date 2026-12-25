import type { IModelDefinition } from '@stainlex/sdk-model';
import type {
  IGeneratedDeclaration,
  IGeneratedMethod,
  IGeneratedSource,
  ILocatedResourceMethod,
} from '@stainlex/writer-kit';

import { toBaseClassName } from '../constants/tree-shaking.constant.js';
import type { ITypeScriptDeclarationSource } from '../interfaces/i-typescript-declaration-source.js';
import type { ITypeScriptSourceIndex } from '../interfaces/i-typescript-source-index.js';
import type { TypeScriptNamingService } from './typescript-naming.service.js';

/**
 * Looks the SDK model's methods and models up in one SDK's TypeScript source (F45, M20 task 1570).
 *
 * @remarks
 * One per build, over the files of `TypeScriptWriter.buildDeclarationSource`. A name is looked for in
 * the file that writes it, then in every file, as an import is written `AccountsAPI.Account` or
 * `Shared.ErrorBody`: the module's alias is dropped until a declaration has the rest.
 */
export class TypeScriptGeneratedSourceService implements IGeneratedSource {
  /**
   * @param source - the files, and the model and resources they are written from.
   * @param index - the declarations read from the files.
   * @param typeScriptNamingService - cases a method's name as the writer does.
   */
  constructor(
    private readonly source: ITypeScriptDeclarationSource,
    private readonly index: ITypeScriptSourceIndex,
    private readonly typeScriptNamingService: TypeScriptNamingService,
  ) {}

  /** {@inheritDoc IGeneratedSource.findMethod} */
  findMethod({ resourcePath, method }: ILocatedResourceMethod): IGeneratedMethod | null {
    const { model, locations, files } = this.source;
    const name = this.typeScriptNamingService.toCamelCase(method.name, model.casing);
    if (resourcePath.length === 0) {
      // A method with no resource is the client's own, whose class is the first file.
      return this.findClassMethod(files[0]?.path ?? '', model.client.className, name);
    }
    const location = locations.find(({ names }) => names.join('.') === resourcePath.join('.'));
    return location === undefined
      ? null
      : this.findClassMethod(location.filePath, location.className, name);
  }

  /** Finds a class's method; under `enable_treeshaking` a resource's are on the class's base. */
  private findClassMethod(
    filePath: string,
    className: string,
    name: string,
  ): IGeneratedMethod | null {
    const methods = this.index.methods.get(filePath);
    return (
      methods?.get(`${className}.${name}`) ??
      methods?.get(`${toBaseClassName(className)}.${name}`) ??
      null
    );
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
    return [written.name, this.typeScriptNamingService.toParamVariantName(written.name)].flatMap(
      (name) => this.findDeclaration(name, '') ?? [],
    );
  }

  /** {@inheritDoc IGeneratedSource.findDeclaration} */
  findDeclaration(name: string, scope: string): IGeneratedDeclaration | null {
    const { declarations } = this.index;
    const segments = name.split('.');
    const candidates = segments.map((_, index) => segments.slice(index).join('.'));
    const files = [declarations.get(scope), ...declarations.values()];
    for (const candidate of candidates) {
      for (const file of files) {
        const declaration = file?.get(candidate);
        if (declaration !== undefined) {
          return declaration;
        }
      }
    }
    return null;
  }
}
