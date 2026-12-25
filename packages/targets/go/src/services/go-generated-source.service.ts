import type { IModelDefinition } from '@stainlex/sdk-model';
import type {
  IGeneratedDeclaration,
  IGeneratedMethod,
  IGeneratedSource,
  ILocatedResourceMethod,
} from '@stainlex/writer-kit';

import { goStreamingMethodSuffix } from '../constants/go-streaming.constant.js';
import type { IGoDeclarationSource } from '../interfaces/i-go-declaration-source.js';
import type { IGoSourceIndex } from '../interfaces/i-go-source-index.js';
import type { GoNamingService } from './go-naming.service.js';

/** What a model's response declaration ends with: nothing, or `Union` for a union. */
const responseSuffixes: readonly string[] = ['', 'Union'];

/** What a model's request form ends with. */
const requestSuffixes: readonly string[] = ['Param', 'UnionParam'];

/**
 * Looks the SDK model's methods and models up in one SDK's Go source (F45, M20 task 1570).
 *
 * @remarks
 * One per build, over the files of `GoWriter.buildDeclarationSource`. A bare name is looked for in the
 * package that writes it, then in any; a qualified one in its own package only, so `param.Opt` and
 * `pagination.CursorPage` are the runtime's, not the SDK's.
 */
export class GoGeneratedSourceService implements IGeneratedSource {
  /**
   * @param source - the files, and what they are written from.
   * @param index - the declarations read from the files.
   * @param goNamingService - names a service and a method as the writer does.
   */
  constructor(
    private readonly source: IGoDeclarationSource,
    private readonly index: IGoSourceIndex,
    private readonly goNamingService: GoNamingService,
  ) {}

  /** {@inheritDoc IGeneratedSource.findMethod} A method that only streams is `<Name>Streaming`. */
  findMethod({ resourcePath, method }: ILocatedResourceMethod): IGeneratedMethod | null {
    const { namingContext } = this.source.context;
    if (resourcePath.length === 0) {
      return null;
    }
    const serviceName = this.goNamingService.toServiceName(resourcePath, namingContext);
    const name = `${serviceName}.${this.goNamingService.toMethodName(method.name, namingContext)}`;
    const { methods } = this.index;
    return methods.get(name) ?? methods.get(`${name}${goStreamingMethodSuffix}`) ?? null;
  }

  /** {@inheritDoc IGeneratedSource.listModelForms} */
  listModelForms(definition: IModelDefinition): readonly IGeneratedDeclaration[] {
    const { models } = this.source.context.model;
    const written = models.find(
      ({ configKeyPath, specPointer, resourcePath }) =>
        configKeyPath === definition.configKeyPath &&
        specPointer === definition.specPointer &&
        resourcePath.join('.') === definition.resourcePath.join('.'),
    );
    if (written === undefined) {
      return [];
    }
    return [responseSuffixes, requestSuffixes].flatMap((suffixes) => {
      const form = suffixes
        .map((suffix) => `${written.name}${suffix}`)
        // Another model of such a name is that model, not a form of this one.
        .filter((name) => name === written.name || models.every((model) => model.name !== name))
        .map((name) => this.findDeclaration(name, ''))
        .find((declaration) => declaration !== null);
      return form ?? [];
    });
  }

  /** {@inheritDoc IGeneratedSource.findDeclaration} */
  findDeclaration(name: string, scope: string): IGeneratedDeclaration | null {
    const { declarations } = this.index;
    const [typeName = name, packageName] = name.split('.').reverse();
    if (packageName !== undefined) {
      return declarations.get(packageName)?.get(typeName) ?? null;
    }
    for (const declared of [declarations.get(scope), ...declarations.values()]) {
      const declaration = declared?.get(typeName);
      if (declaration !== undefined) {
        return declaration;
      }
    }
    return null;
  }
}
