import type { ISdkModel } from '@stainlex/sdk-model';
import type { ITargetInspection, ITargetWriter, IUnwritableShape } from '@stainlex/writer-kit';

import { ShapeMemberKind } from '../enums/shape-member-kind.enum.js';
import type { IMemberSkips } from '../interfaces/i-member-skips.js';
import type { IShapeMember } from '../interfaces/i-shape-member.js';
import type { ITargetSkipOutcome } from '../interfaces/i-target-skip-outcome.js';
import type { ShapeMemberService } from './shape-member.service.js';
import type { SkippedMemberCascadeService } from './skipped-member-cascade.service.js';

/**
 * `build --skip-unsupported` (design v1 §4.2-§4.4, H-5 (d), H-7 (a); task 1313): leaves each method
 * or model a target cannot write yet out of that target's SDK, as a config `skip` would, instead of
 * not building the target.
 *
 * @remarks
 * - The skips are written into the target's own copy of the SDK model before its writer writes it
 *   (`excludedTargets`), and the writer inspects the copy again, until no shape is left: a skip can
 *   leave another member refused, and each pass only adds skips from a finite set, so it ends.
 * - A refused method or model is skipped; a refused pagination scheme is dropped from the target
 *   with every method that uses it (ruling Q4 (b)); every model and method that names a skipped
 *   model is skipped too (`SkippedMemberCascadeService`, ruling Q3 (a)).
 * - A shape of the client, the package or a resource as a whole, or one a skip does not clear,
 *   blocks the target as it does without the flag (ruling (c)): nothing is skipped and that pass's
 *   shapes are reported.
 */
export class UnsupportedSkipService {
  /**
   * @param shapeMemberService - finds the member each shape belongs to.
   * @param skippedMemberCascadeService - closes the skips over model uses and writes them in.
   */
  constructor(
    private readonly shapeMemberService: ShapeMemberService,
    private readonly skippedMemberCascadeService: SkippedMemberCascadeService,
  ) {}

  /**
   * Skips every member the target cannot write yet, to a fixed point.
   *
   * @param writer - the target's writer: its target and its inspection, all a skip reads.
   * @param model - the SDK model.
   * @param firstInspection - the writer's inspection of `model`.
   * @returns the model the writer writes, its last inspection and the members left out.
   */
  skipUnsupported(
    writer: Pick<ITargetWriter, 'target' | 'inspect'>,
    model: ISdkModel,
    firstInspection: ITargetInspection,
  ): ITargetSkipOutcome {
    const { skippedMemberCascadeService } = this;
    const skips: IMemberSkips = { target: writer.target, skippedMembers: [], droppedSchemes: [] };
    let writtenModel = model;
    let inspection = firstInspection;
    while (inspection.shapes.length > 0) {
      if (!this.addShapeSkips(inspection.shapes, writtenModel, skips)) {
        return { writtenModel: model, inspection, skippedMembers: [] };
      }
      skippedMemberCascadeService.closeOverModelUses(model, skips);
      writtenModel = skippedMemberCascadeService.applySkips(model, skips);
      inspection = writer.inspect(writtenModel);
    }
    return { writtenModel, inspection, skippedMembers: skips.skippedMembers };
  }

  /**
   * Adds a skip for each shape's member.
   *
   * @param shapes - one inspection's shapes.
   * @param model - the model that inspection read.
   * @param skips - the skips so far; extended in place.
   * @returns whether every shape has a member and at least one skip was added: else no skip clears
   *   the shapes, and the target is blocked.
   */
  private addShapeSkips(
    shapes: readonly IUnwritableShape[],
    model: ISdkModel,
    skips: IMemberSkips,
  ): boolean {
    const members = shapes.map((shape) => this.shapeMemberService.resolveMember(shape, model));
    if (members.includes(null)) {
      return false;
    }
    const skipCount = skips.skippedMembers.length + skips.droppedSchemes.length;
    shapes.forEach((shape, index) => {
      const member = members[index];
      if (member !== null && member !== undefined) {
        this.addMemberSkip(shape, member, model, skips);
      }
    });
    return skips.skippedMembers.length + skips.droppedSchemes.length > skipCount;
  }

  /**
   * Skips one refused member, once: a method or model itself; a pagination scheme dropped, with each
   * method the target writes that uses it.
   */
  private addMemberSkip(
    refusal: IUnwritableShape,
    member: IShapeMember,
    model: ISdkModel,
    skips: IMemberSkips,
  ): void {
    const { kind } = member;
    if (kind === ShapeMemberKind.paginationScheme) {
      this.dropScheme(refusal, member.name, model, skips);
      return;
    }
    const isSkipped = skips.skippedMembers.some(
      (skipped) => skipped.kind === kind && skipped.name === member.name,
    );
    if (!isSkipped) {
      skips.skippedMembers.push({
        ...member,
        kind,
        target: skips.target,
        reason: `${this.toPhrase(refusal)} yet`,
        isPatchable: member.configKeyPath !== null,
        refusal,
      });
    }
  }

  /**
   * Drops a refused pagination scheme from the target, once, and skips each method the target
   * writes that uses it (ruling Q4 (b)).
   */
  private dropScheme(
    refusal: IUnwritableShape,
    schemeName: string,
    model: ISdkModel,
    skips: IMemberSkips,
  ): void {
    const { skippedMembers, droppedSchemes, target } = skips;
    if (droppedSchemes.includes(schemeName)) {
      return;
    }
    droppedSchemes.push(schemeName);
    const usingMethods = this.shapeMemberService
      .listNamedMethods(model)
      .filter(
        ({ method, name }) =>
          method.pagination?.schemeName === schemeName &&
          !method.excludedTargets.includes(target) &&
          !skippedMembers.some(
            (skipped) => skipped.kind === ShapeMemberKind.method && skipped.name === name,
          ),
      );
    for (const namedMethod of usingMethods) {
      skippedMembers.push({
        ...this.shapeMemberService.toMethodMember(namedMethod),
        kind: ShapeMemberKind.method,
        target,
        reason: `its pagination scheme \`${schemeName}\` cannot be written yet: ${this.toPhrase(refusal)}`,
        isPatchable: false,
        refusal,
      });
    }
  }

  /** A refusal in the user's words: its registry row's phrase, else its description. */
  private toPhrase(refusal: IUnwritableShape): string {
    return refusal.userPhrase ?? refusal.description;
  }
}
