import type { ISdkModel } from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';

import { resolveResourceFileStems } from '../constants/go-resource-file-stem.constant.js';
import { goTarget } from '../constants/go-target.constant.js';
import { listWrittenResources } from '../constants/go-written-scope.constant.js';
import type { IGoResourceFileStems } from '../interfaces/i-go-resource-file-stems.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { GoNamingService } from './go-naming.service.js';

/**
 * Names each resource's source and test file, no two alike (`resolveResourceFileStems`, M8 task
 * 736), so the writer, the generated tests and `api.md` name one file the same way.
 */
export class GoFileNameService {
  /** Each SDK model's file names, by resource path, resolved on first use. */
  private readonly stemsByModel = new WeakMap<
    ISdkModel,
    ReadonlyMap<string, IGoResourceFileStems>
  >();

  /**
   * @param goNamingService - names each resource's files before any clash.
   */
  constructor(private readonly goNamingService: GoNamingService) {}

  /**
   * Names a resource's source file.
   *
   * @param resourcePath - the resource's snake_case config names, from the top-level resource down.
   * @param context - the SDK model, whose resources share the root package, and its naming.
   * @returns the file's path from the SDK's root, for example `card.go`.
   * @throws UnwritableSdkModelException for a resource the model does not write.
   */
  toSourceFilePath(resourcePath: readonly string[], context: IGoTypeContext): string {
    return `${this.requireStems(resourcePath, context).source}.go`;
  }

  /**
   * Names a resource's endpoint test file.
   *
   * @param resourcePath - the resource's snake_case config names, from the top-level resource down.
   * @param context - the SDK model and its naming.
   * @returns the file's path from the SDK's root, for example `card_test.go`.
   * @throws UnwritableSdkModelException for a resource the model does not write.
   */
  toTestFilePath(resourcePath: readonly string[], context: IGoTypeContext): string {
    return `${this.requireStems(resourcePath, context).test}_test.go`;
  }

  /** A resource's file names. */
  private requireStems(
    resourcePath: readonly string[],
    context: IGoTypeContext,
  ): IGoResourceFileStems {
    const key = resourcePath.join('.');
    const stemsByResource = this.stemsByModel.get(context.model) ?? this.resolveStems(context);
    const stems = stemsByResource.get(key);
    if (stems === undefined) {
      throw new UnwritableSdkModelException(goTarget, `resource ${key}`, 'its file name');
    }
    return stems;
  }

  /** Resolves and keeps the file names of every resource a model writes. */
  private resolveStems({
    model,
    namingContext,
  }: IGoTypeContext): ReadonlyMap<string, IGoResourceFileStems> {
    const paths = listWrittenResources(model.resources).map(({ resourcePath }) => resourcePath);
    const stems = resolveResourceFileStems(
      paths.map((path) => this.goNamingService.toResourceFileStem(path, namingContext)),
    );
    const stemsByResource = new Map(
      stems.map((stem, index) => [paths[index]?.join('.') ?? '', stem]),
    );
    this.stemsByModel.set(model, stemsByResource);
    return stemsByResource;
  }
}
