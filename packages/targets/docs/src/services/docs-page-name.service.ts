import type { IMethodModel, IResourceModel, ISdkModel } from '@stainlex/sdk-model';
import {
  type IUnwritableShape,
  type IUnwritableShapeOrigin,
  toRowShape,
} from '@stainlex/writer-kit';

import { docsSiteRefusalRows } from '../constants/docs-refusal-registry.constant.js';

/**
 * A name that can be one part of a page's address and a folder of `dist/` on every operating system:
 * letters and digits of any script, `$`, `_`, `~` and `-`, with single dots between them.
 */
const pageNamePattern = /^[\p{L}\p{M}\p{N}$_~-]+(?:\.[\p{L}\p{M}\p{N}$_~-]+)*$/u;

/**
 * Finds the resource and method names that cannot be part of a page's address, such as `a/b` or `..`
 * (M20 task 1552): the site makes one page per resource and method, under its name.
 *
 * @remarks
 * - Only documented resources and methods are looked at, as only they get a page.
 * - A name `--skip-unsupported` leaves out of the target is still refused: the site documents every
 *   language's SDK from one document, so leaving the name out of this target does not remove its page.
 */
export class DocsPageNameService {
  /**
   * Lists the names that cannot be part of an address.
   *
   * @param model - the SDK model.
   * @returns one shape per name, in model order.
   */
  findShapes(model: ISdkModel): readonly IUnwritableShape[] {
    return [
      ...this.findMethodShapes(model.client.methods, []),
      ...model.resources.flatMap((resource) => this.findResourceShapes(resource, [])),
    ];
  }

  /** Lists a documented resource's own bad name, then its methods' and its sub-resources'. */
  private findResourceShapes(
    resource: IResourceModel,
    ancestors: readonly string[],
  ): readonly IUnwritableShape[] {
    if (!resource.isDocumented) {
      return [];
    }
    const resourcePath = [...ancestors, resource.name];
    const subject = resourcePath.join('.');
    const ownShapes = this.isPageName(resource.name)
      ? []
      : [
          this.toShape(resource.name, {
            description: `resource ${subject}`,
            specPointer: null,
            configKeyPath: `resources.${resourcePath.join('.subresources.')}`,
            subject,
          }),
        ];
    return [
      ...ownShapes,
      ...this.findMethodShapes(resource.methods, resourcePath),
      ...resource.subresources.flatMap((child) => this.findResourceShapes(child, resourcePath)),
    ];
  }

  private findMethodShapes(
    methods: readonly IMethodModel[],
    resourcePath: readonly string[],
  ): readonly IUnwritableShape[] {
    return methods
      .filter(({ isDocumented, name }) => isDocumented && !this.isPageName(name))
      .map(({ name, specPointer, configKeyPath }) => {
        const subject = [...resourcePath, name].join('.');
        return this.toShape(name, {
          description: `method ${subject}`,
          specPointer,
          configKeyPath,
          subject,
        });
      });
  }

  private isPageName(name: string): boolean {
    return pageNamePattern.test(name);
  }

  /** Builds the refusal of one name, which its message quotes. */
  private toShape(name: string, origin: IUnwritableShapeOrigin): IUnwritableShape {
    const row = docsSiteRefusalRows.pageName;
    return toRowShape(row, {
      ...origin,
      description: `${origin.description}: ${row.reason}`,
      userDetail: name,
    });
  }
}
