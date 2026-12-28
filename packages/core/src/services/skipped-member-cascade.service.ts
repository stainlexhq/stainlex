import type { IMethodModel, IResourceModel, ISdkModel } from '@stainlex/sdk-model';

import { ShapeMemberKind } from '../enums/shape-member-kind.enum.js';
import type { IMemberSkips } from '../interfaces/i-member-skips.js';
import type { INamedMethod } from '../interfaces/i-named-method.js';
import type { ISkipCandidate } from '../interfaces/i-skip-candidate.js';
import type { ShapeMemberService } from './shape-member.service.js';

/**
 * Closes `--skip-unsupported`'s skips over what uses them, and writes them into a target's copy of
 * the SDK model (design v1 §4.2, H-5 (d); ruling Q3 (a), task 1313).
 *
 * @remarks
 * - A skipped model would leave a written type naming a type that does not exist, and Go raises no
 *   refusal for that, so core skips every declared model and every method whose types name a
 *   skipped model, transitively, for every target, from the SDK model's own types.
 * - A skip is written as a config `skip` is: the target joins the member's `excludedTargets`, which
 *   every writer and artefact already honours. A dropped pagination scheme leaves the target's
 *   copy, since no Stainless key skips one.
 */
export class SkippedMemberCascadeService {
  /**
   * @param shapeMemberService - lists each model and method with the models its types name.
   */
  constructor(private readonly shapeMemberService: ShapeMemberService) {}

  /**
   * Adds every model and method that names a skipped model, until none is left to add.
   *
   * @param model - the SDK model before any skip.
   * @param skips - the skips so far; extended in place.
   */
  closeOverModelUses(model: ISdkModel, skips: IMemberSkips): void {
    let skippedCount = -1;
    while (skippedCount !== skips.skippedMembers.length) {
      skippedCount = skips.skippedMembers.length;
      for (const candidate of this.shapeMemberService.listSkipCandidates(model)) {
        this.skipIfUsesSkippedModel(skips, candidate);
      }
    }
  }

  /**
   * Writes the skips into a copy of the SDK model: each skipped method and model excludes the
   * target, each method hidden from the MCP server is no longer exposed there, and each dropped
   * pagination scheme is gone.
   *
   * @param model - the SDK model before any skip.
   * @param skips - the skips.
   * @returns the model the target's writer writes.
   */
  applySkips(model: ISdkModel, skips: IMemberSkips): ISdkModel {
    const names = new Set(skips.skippedMembers.map(({ kind, name }) => `${kind}:${name}`));
    const isSkipped = (kind: ShapeMemberKind, name: string): boolean =>
      names.has(`${kind}:${name}`);
    const exclude = (excludedTargets: readonly string[]): string[] => [
      ...excludedTargets,
      skips.target,
    ];
    const toMethod = ({ name, method }: INamedMethod): IMethodModel =>
      isSkipped(ShapeMemberKind.method, name)
        ? { ...method, excludedTargets: exclude(method.excludedTargets) }
        : skips.mcpHiddenMembers.some((hidden) => hidden.name === name)
          ? { ...method, mcp: { ...method.mcp, isExposed: false } }
          : method;
    const toResource = (
      resource: IResourceModel,
      parentNames: readonly string[],
    ): IResourceModel => {
      const resourceNames = [...parentNames, resource.name];
      return {
        ...resource,
        methods: resource.methods.map((method) =>
          toMethod({ name: [...resourceNames, method.name].join('.'), method }),
        ),
        subresources: resource.subresources.map((child) => toResource(child, resourceNames)),
      };
    };
    return {
      ...model,
      models: model.models.map((definition) =>
        isSkipped(ShapeMemberKind.model, definition.name)
          ? { ...definition, excludedTargets: exclude(definition.excludedTargets) }
          : definition,
      ),
      resources: model.resources.map((resource) => toResource(resource, [])),
      client: {
        ...model.client,
        methods: model.client.methods.map((method) => toMethod({ name: method.name, method })),
      },
      paginationSchemes: model.paginationSchemes.filter(
        ({ name }) => !skips.droppedSchemes.includes(name),
      ),
    };
  }

  /**
   * Skips a method or model the target still writes when it names a skipped model.
   *
   * @param skips - the skips so far; extended in place.
   * @param candidate - the member, the targets that already leave it out and the models it names.
   */
  private skipIfUsesSkippedModel(skips: IMemberSkips, candidate: ISkipCandidate): void {
    const { skippedMembers, target } = skips;
    const { member } = candidate;
    const { kind } = member;
    const isSkipped = (memberKind: ShapeMemberKind, memberName: string): boolean =>
      skippedMembers.some((skipped) => skipped.kind === memberKind && skipped.name === memberName);
    const usedSkippedModel = candidate.usedModelNames.find((usedName) =>
      isSkipped(ShapeMemberKind.model, usedName),
    );
    if (
      kind === ShapeMemberKind.paginationScheme ||
      usedSkippedModel === undefined ||
      candidate.excludedTargets.includes(target) ||
      isSkipped(kind, member.name)
    ) {
      return;
    }
    skippedMembers.push({
      ...member,
      kind,
      target,
      reason: `it uses \`${usedSkippedModel}\`, which is skipped`,
      isPatchable: false,
    });
  }
}
