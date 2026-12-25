import type { IMethodModel, IResourceModel, ISdkModel } from '@stainlex/sdk-model';

import type { ILocatedResourceMethod } from '../interfaces/i-located-resource-method.js';
import type { ISnippetCheckUnit } from '../interfaces/i-snippet-check-unit.js';
import type { CodeSnippetService } from './code-snippet.service.js';

/** The name of a method's generated (or hand-written) default snippet in a unit's stem. */
const defaultSnippetName = 'default';

/**
 * Turns every snippet `CodeSnippetService` renders for a model into a compile unit, so a target's
 * snippet check compiles exactly what SDKJSON, the docs and the MCP tools show (F36, M8 task 717).
 *
 * @remarks
 * - Methods are visited in model order: the client's own methods, then each resource's methods
 *   and subresources, depth first. A method the profile writes no snippet for, or whose values no
 *   snippet can be written with, has no unit: its omission is already a `Test/ValueOmitted`.
 * - A hand-written `x-stainless-snippets` entry is a unit too, so a broken one fails the check with
 *   the method it belongs to.
 */
export class SnippetCheckUnitService {
  /**
   * @param codeSnippetService - the target's snippet renderer.
   */
  constructor(private readonly codeSnippetService: CodeSnippetService) {}

  /**
   * Builds the units of every snippet in a model.
   *
   * @param model - the SDK model.
   * @returns the units, in model order, default snippet before custom ones.
   */
  buildUnits(model: ISdkModel): readonly ISnippetCheckUnit[] {
    return this.listMethods(model).flatMap((located) => {
      const snippets = this.codeSnippetService.renderMethodSnippets(model, located);
      if (snippets === null) {
        return [];
      }
      const methodPath = [...located.resourcePath, located.method.name].join('.');
      const defaultUnits =
        snippets.defaultSnippet === null
          ? []
          : [{ stem: `${methodPath}.${defaultSnippetName}`, content: snippets.defaultSnippet }];
      const customUnits = snippets.customSnippets.map(({ content }, index) => ({
        stem: `${methodPath}.custom-${index + 1}`,
        content,
      }));
      return [...defaultUnits, ...customUnits];
    });
  }

  /**
   * Lists every method with the resources that reach it.
   *
   * @param model - the SDK model.
   * @returns the client's methods, then each top-level resource's, depth first.
   */
  private listMethods(model: ISdkModel): readonly ILocatedResourceMethod[] {
    return [
      ...this.locate([], model.client.methods),
      ...model.resources.flatMap((resource) => this.listResourceMethods([], resource)),
    ];
  }

  /**
   * Lists a resource's methods, then its subresources'.
   *
   * @param parentPath - the resource names above the resource.
   * @param resource - the resource.
   */
  private listResourceMethods(
    parentPath: readonly string[],
    resource: IResourceModel,
  ): readonly ILocatedResourceMethod[] {
    const resourcePath = [...parentPath, resource.name];
    return [
      ...this.locate(resourcePath, resource.methods),
      ...resource.subresources.flatMap((subresource) =>
        this.listResourceMethods(resourcePath, subresource),
      ),
    ];
  }

  /**
   * Pairs methods with the path that reaches them.
   *
   * @param resourcePath - the resource names from the client.
   * @param methods - the methods of the last resource.
   */
  private locate(
    resourcePath: readonly string[],
    methods: readonly IMethodModel[],
  ): readonly ILocatedResourceMethod[] {
    return methods.map((method) => ({ resourcePath, method }));
  }
}
