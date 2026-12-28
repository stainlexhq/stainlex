import type { ISdkModel } from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';

import {
  findFreeStem,
  resolveResourceFileStems,
} from '../constants/go-resource-file-stem.constant.js';
import { goTarget, goTestFileSuffix } from '../constants/go-target.constant.js';
import { listWrittenResources } from '../constants/go-written-scope.constant.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { GoNamingService } from './go-naming.service.js';

/**
 * Names each resource's source and test file, no two alike (`resolveResourceFileStems`, M8 task
 * 736), so the writer, the generated tests and `api.md` name one file the same way.
 */
export class GoFileNameService {
  /** Each SDK model's file names, by resource path, resolved on first use. */
  private readonly stemsByModel = new WeakMap<ISdkModel, ReadonlyMap<string, string>>();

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
    return `${this.requireStem(resourcePath, context)}.go`;
  }

  /**
   * Names a resource's endpoint test file: its source file's name, unless a test the SDK writes from
   * the README's examples has it, such as `usage_test.go` beside a `usage` resource.
   *
   * @param resourcePath - the resource's snake_case config names, from the top-level resource down.
   * @param context - the SDK model and its naming.
   * @param examplePaths - the example tests this SDK really has (`GoExampleTestService.listFiles`).
   * @returns the file's path from the SDK's root, for example `card_test.go`.
   * @throws UnwritableSdkModelException for a resource the model does not write.
   */
  toTestFilePath(
    resourcePath: readonly string[],
    context: IGoTypeContext,
    examplePaths: readonly string[],
  ): string {
    const stem = this.requireStem(resourcePath, context);
    const resourceStems = new Set(this.resolveStems(context).values());
    const testStem = findFreeStem(
      stem,
      (candidate) =>
        examplePaths.includes(`${candidate}${goTestFileSuffix}`) ||
        (candidate !== stem && resourceStems.has(candidate)),
    );
    return `${testStem}${goTestFileSuffix}`;
  }

  /** A resource's file name, without `.go`. */
  private requireStem(resourcePath: readonly string[], context: IGoTypeContext): string {
    const path = resourcePath.join('.');
    const stem = this.resolveStems(context).get(path);
    if (stem === undefined) {
      throw new UnwritableSdkModelException(goTarget, `resource ${path}`, 'its file name');
    }
    return stem;
  }

  /** The file names of every resource a model writes, resolved once per model. */
  private resolveStems({ model, namingContext }: IGoTypeContext): ReadonlyMap<string, string> {
    const known = this.stemsByModel.get(model);
    if (known !== undefined) {
      return known;
    }
    const stems = resolveResourceFileStems(
      listWrittenResources(model.resources).map(({ resourcePath }) => {
        const stem = this.goNamingService.toResourceFileStem(resourcePath, namingContext);
        return {
          path: resourcePath.join('.'),
          stem,
          isOwnName: resourcePath.join('').toLowerCase() === stem,
        };
      }),
    );
    this.stemsByModel.set(model, stems);
    return stems;
  }
}
