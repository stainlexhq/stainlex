import { type ISdkModel, mcpServerPackageDirectory } from '@stainlex/sdk-model';
import {
  type ITargetInspection,
  type ITargetWriter,
  type IUnwritableShape,
  UnwritableShapeKind,
} from '@stainlex/writer-kit';

import { ShapeMemberKind } from '../enums/shape-member-kind.enum.js';
import type { IMcpRefusalOutcome } from '../interfaces/i-mcp-refusal-outcome.js';
import type { ISkippedMember } from '../interfaces/i-skipped-member.js';
import type { ShapeMemberService } from './shape-member.service.js';
import type { SkippedMemberCascadeService } from './skipped-member-cascade.service.js';

/**
 * Leaves out what the generated MCP server cannot have, so that a problem of the server never stops the SDK (F31, R93).
 *
 * @remarks
 * It works on the shapes that speak of the server alone (`IUnwritableShape.mcpServerAdvice`), with or without
 * `--skip-unsupported`, and leaves out as little as clears them:
 * - a method, such as the second one with a tool name, leaves the server, as `mcp: false` would do;
 * - an image without a usable name leaves the server without its Docker files;
 * - any other shape, such as a credential nothing can fill, leaves the SDK without a server and its npm package.
 */
export class McpRefusalService {
  /**
   * @param shapeMemberService - finds the method a shape belongs to.
   * @param skippedMemberCascadeService - writes the hidden methods into the model.
   */
  constructor(
    private readonly shapeMemberService: ShapeMemberService,
    private readonly skippedMemberCascadeService: SkippedMemberCascadeService,
  ) {}

  /**
   * Leaves out what the shapes name, and inspects the model again.
   *
   * @param writer - the target's writer.
   * @param model - the SDK model.
   * @param inspection - the writer's inspection of `model`.
   * @returns the model to write, its inspection and what was left out; everything as it was without such a shape.
   */
  leaveOut(
    writer: Pick<ITargetWriter, 'target' | 'inspect'>,
    model: ISdkModel,
    inspection: ITargetInspection,
  ): IMcpRefusalOutcome {
    const refusals = inspection.shapes.filter(
      ({ mcpServerAdvice }) => mcpServerAdvice !== undefined,
    );
    if (refusals.length === 0) {
      return { writtenModel: model, inspection, mcpHiddenMembers: [], mcpOmissions: [] };
    }
    const mcpHiddenMembers = refusals.flatMap((refusal) =>
      this.toHiddenMember(refusal, model, writer.target),
    );
    const serverRefusals = refusals.filter(
      (refusal) =>
        refusal.kind !== UnwritableShapeKind.mcpDockerImageWithoutName &&
        !mcpHiddenMembers.some((member) => member.refusal === refusal),
    );
    const outcome =
      serverRefusals.length > 0
        ? {
            writtenModel: this.removeServer(model),
            mcpHiddenMembers: [],
            mcpOmissions: serverRefusals,
          }
        : {
            writtenModel: this.removeParts(model, writer.target, refusals, mcpHiddenMembers),
            mcpHiddenMembers,
            mcpOmissions: refusals.filter(
              ({ kind }) => kind === UnwritableShapeKind.mcpDockerImageWithoutName,
            ),
          };
    return { ...outcome, inspection: writer.inspect(outcome.writtenModel) };
  }

  /** Finds the method a refusal belongs to, as the member to hide; none for one of the server as a whole. */
  private toHiddenMember(
    refusal: IUnwritableShape,
    model: ISdkModel,
    target: string,
  ): ISkippedMember[] {
    const member = this.shapeMemberService.resolveRefusedMember(refusal, model, target);
    if (member?.kind !== ShapeMemberKind.method) {
      return [];
    }
    return [
      {
        ...member,
        kind: member.kind,
        target,
        reason: refusal.userPhrase ?? refusal.description,
        isPatchable: member.isSkippableInConfig && member.configKeyPath !== null,
        refusal,
      },
    ];
  }

  /** Takes the server, and the npm package it is published as, out of the model. */
  private removeServer(model: ISdkModel): ISdkModel {
    const { typescriptTarget } = model;
    return {
      ...model,
      typescriptTarget: typescriptTarget === null ? null : { ...typescriptTarget, mcpServer: null },
      targetPackages: model.targetPackages.filter(
        ({ directory }) => directory !== mcpServerPackageDirectory,
      ),
    };
  }

  /** Takes the hidden methods out of the server and, when its name is refused, the Docker image. */
  private removeParts(
    model: ISdkModel,
    target: string,
    refusals: readonly IUnwritableShape[],
    mcpHiddenMembers: ISkippedMember[],
  ): ISdkModel {
    const writtenModel = this.skippedMemberCascadeService.applySkips(model, {
      target,
      skippedMembers: [],
      mcpHiddenMembers,
      droppedSchemes: [],
    });
    const { typescriptTarget } = writtenModel;
    const mcpServer = typescriptTarget?.mcpServer ?? null;
    return refusals.some(({ kind }) => kind === UnwritableShapeKind.mcpDockerImageWithoutName) &&
      typescriptTarget !== null &&
      mcpServer !== null
      ? {
          ...writtenModel,
          typescriptTarget: { ...typescriptTarget, mcpServer: { ...mcpServer, docker: null } },
        }
      : writtenModel;
  }
}
