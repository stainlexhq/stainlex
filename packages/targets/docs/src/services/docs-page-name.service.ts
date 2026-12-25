import type { IMethodModel, IResourceModel, ISdkModel } from '@stainlex/sdk-model';
import {
  type IUnwritableShape,
  type IUnwritableShapeOrigin,
  type IUnwritableShapeRow,
  toRowShape,
} from '@stainlex/writer-kit';

import {
  docsSiteRefusalRows,
  maximumPageNameBytes,
} from '../constants/docs-refusal-registry.constant.js';

/**
 * A name that can be one part of a page's address and a folder of `dist/` on every operating system:
 * letters and digits of any script, `$`, `_`, `~` and `-`, with single dots between them.
 */
const pageNamePattern = /^[\p{L}\p{M}\p{N}$_~-]+(?:\.[\p{L}\p{M}\p{N}$_~-]+)*$/u;

/**
 * Finds the resource and method names that cannot be part of a page's address, such as `a/b` or `..`,
 * or that would share a page with a sibling, such as `Pets` and `pets` (M20 task 1552): the site makes
 * one page per resource and method, under its name.
 *
 * @remarks
 * - Only documented resources and methods are looked at, as only they get a page.
 * - A name `--skip-unsupported` leaves out of the target is still refused: the site documents every
 *   language's SDK from one document, so leaving the name out of this target does not remove its page.
 */
export class DocsPageNameService {
  /**
   * Lists the names that cannot be part of an address, or that take a sibling's.
   *
   * @param model - the SDK model.
   * @returns one shape per name, in model order.
   */
  findShapes(model: ISdkModel): readonly IUnwritableShape[] {
    return [
      ...this.findMethodShapes(model.client.methods, []),
      ...this.findResourceShapes(model.resources, []),
    ];
  }

  /** Lists each documented resource's own bad name, then its methods' and its sub-resources'. */
  private findResourceShapes(
    resources: readonly IResourceModel[],
    ancestors: readonly string[],
  ): readonly IUnwritableShape[] {
    const earlierNames = new Map<string, string>();
    return resources
      .filter(({ isDocumented }) => isDocumented)
      .flatMap((resource) => {
        const resourcePath = [...ancestors, resource.name];
        const subject = resourcePath.join('.');
        return [
          ...this.checkName(resource.name, earlierNames, {
            description: `resource ${subject}`,
            specPointer: null,
            configKeyPath: `resources.${resourcePath.join('.subresources.')}`,
            subject,
          }),
          ...this.findMethodShapes(resource.methods, resourcePath),
          ...this.findResourceShapes(resource.subresources, resourcePath),
        ];
      });
  }

  private findMethodShapes(
    methods: readonly IMethodModel[],
    resourcePath: readonly string[],
  ): readonly IUnwritableShape[] {
    const earlierNames = new Map<string, string>();
    return methods
      .filter(({ isDocumented }) => isDocumented)
      .flatMap(({ name, specPointer, configKeyPath }) => {
        const subject = [...resourcePath, name].join('.');
        return this.checkName(name, earlierNames, {
          description: `method ${subject}`,
          specPointer,
          configKeyPath,
          subject,
        });
      });
  }

  /**
   * Checks one name against the rules and against its earlier siblings.
   *
   * @param name - the name.
   * @param earlierNames - the siblings before it, by the name a file system takes them for; the name is
   *   added to it.
   * @param origin - where the name comes from.
   * @returns its refusal, or none.
   */
  private checkName(
    name: string,
    earlierNames: Map<string, string>,
    origin: IUnwritableShapeOrigin,
  ): readonly IUnwritableShape[] {
    if (!pageNamePattern.test(name)) {
      return [this.toShape(docsSiteRefusalRows.pageName, name, origin)];
    }
    if (Buffer.byteLength(name) > maximumPageNameBytes) {
      return [this.toShape(docsSiteRefusalRows.longPageName, name, origin)];
    }
    const fileName = name.normalize('NFC').toLowerCase();
    const earlierName = earlierNames.get(fileName);
    if (earlierName !== undefined) {
      const bothNames = `${earlierName}\` and \`${name}`;
      return [this.toShape(docsSiteRefusalRows.collidingPageName, bothNames, origin)];
    }
    earlierNames.set(fileName, name);
    return [];
  }

  /** Builds the refusal of one name, whose message quotes the detail. */
  private toShape(
    row: IUnwritableShapeRow,
    userDetail: string,
    origin: IUnwritableShapeOrigin,
  ): IUnwritableShape {
    return toRowShape(row, {
      ...origin,
      description: `${origin.description}: ${row.reason}`,
      userDetail,
    });
  }
}
