import type { KeyPathService } from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';

import {
  commonPaginationPurposes,
  emptyPageStopPurposes,
  kindPaginationPurposes,
  requiredKindPaginationPurposes,
} from '../constants/pagination-purposes.constant.js';
import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IConfigFinding } from '../interfaces/i-config-finding.js';
import type { IPaginationPropertyModel } from '../interfaces/i-pagination-property-model.js';
import type { IPaginationSchemeModel } from '../interfaces/i-pagination-scheme-model.js';

/** The purpose a request parameter's name ends in; every other purpose is a response field's. */
const requestPurposeSuffix = '_param';

/** The purpose that sits on each item rather than on the page. */
const itemFieldPurpose = 'cursor_item_id';

/** The purpose either side may carry: the page size is sent, and some APIs echo it. */
const eitherSidePurpose = 'max_per_page';

/** The extension a fragment's purpose is written in. */
const paginationPropertyKey = 'x-stainless-pagination-property';

/**
 * Checks a pagination scheme's purposes (F13) and lists each problem at its config key, with F13's
 * codes, all Errors:
 * - a purpose the scheme's kind does not use, on the wrong side (a `*_param` in the response), or
 *   off its place (`cursor_item_id` not on the item, any other on it): `Pagination/UnusedPurposeConfig`;
 * - a purpose given twice: `Pagination/DuplicatePurpose`;
 * - `items` that is not an array: `Pagination/UnsupportedItemsSchemaType`;
 * - `has_next_page` that is not a boolean: `Pagination/ExpectedHasNextPageToBeBoolean`;
 * - no `items`, or none of what fetches the kind's next page, one finding per missing purpose, at
 *   the `request` or `response` that should carry it: `Pagination/MissingProperty`, because
 *   stainlex does not infer an untagged field's purpose (UNCONFIRMED, D38);
 * - `continue_on_empty_items` on an `offset` or `page_number` scheme with no stop field:
 *   `Config/NotYetHonoured`, listed apart by `checkEmptyPageStop`, because the scheme still pages.
 *
 * It raises nothing itself: `PaginationSchemeService` locates and raises what it lists.
 */
export class PaginationPurposeCheckService {
  /**
   * @param keyPathService - reads each field's config key path back into tokens.
   */
  constructor(private readonly keyPathService: KeyPathService) {}

  /**
   * Checks one scheme.
   *
   * @param scheme - the scheme, its fields read.
   * @param tokens - the scheme's config key, for example `['pagination', '[0]']`.
   * @returns the findings, in field order, then the missing purposes; empty when the scheme can
   *   page.
   */
  checkScheme(scheme: IPaginationSchemeModel, tokens: readonly string[]): IConfigFinding[] {
    const allowed = [
      ...commonPaginationPurposes,
      ...(kindPaginationPurposes.get(scheme.kind) ?? []),
    ];
    const seen: string[] = [];
    const findings: IConfigFinding[] = [];
    for (const property of [...scheme.requestProperties, ...scheme.responseProperties]) {
      const purpose = property.paginationPurpose;
      if (purpose !== null) {
        const isRequest = scheme.requestProperties.includes(property);
        findings.push(...this.checkProperty(property, isRequest, allowed, seen));
        seen.push(purpose);
      }
    }
    return [...findings, ...this.checkRequiredPurposes(scheme, tokens, seen)];
  }

  /**
   * Checks that a scheme which steps past an empty page can still stop: an `offset` or
   * `page_number` scheme with `continue_on_empty_items` needs a `has_next_page` field or the total
   * the response states, or the generated SDK would page forever.
   *
   * @param scheme - the scheme, its fields read.
   * @param tokens - the scheme's config key.
   * @returns a `Config/NotYetHonoured` Error at `continue_on_empty_items`, owner F13, or `null`
   *   when the scheme can stop or does not step past an empty page.
   */
  checkEmptyPageStop(
    scheme: IPaginationSchemeModel,
    tokens: readonly string[],
  ): IConfigFinding | null {
    const stopPurposes = emptyPageStopPurposes.get(scheme.kind);
    if (!scheme.continuesOnEmptyItems || stopPurposes === undefined) {
      return null;
    }
    const hasStop = [...scheme.requestProperties, ...scheme.responseProperties].some(
      ({ paginationPurpose }) =>
        paginationPurpose !== null && stopPurposes.includes(paginationPurpose),
    );
    return hasStop
      ? null
      : {
          code: 'Config/NotYetHonoured',
          severity: DiagnosticSeverity.error,
          message: `The ${scheme.kind} scheme ${scheme.name} continues past empty pages but tags no field with ${stopPurposes.join(' or ')}, so paging would never stop; continue_on_empty_items without a stop field is not honoured yet, and an empty page stops paging.`,
          detail: 'Owner: F13.',
          keyTokens: [...tokens, 'continue_on_empty_items'],
          fix: `Tag a response field with x-stainless-pagination-property: { purpose: ${stopPurposes[0] ?? ''} }, or remove continue_on_empty_items.`,
        };
  }

  /** Checks one purposed field. */
  private checkProperty(
    property: IPaginationPropertyModel,
    isRequest: boolean,
    allowed: readonly string[],
    seen: readonly string[],
  ): IConfigFinding[] {
    const purpose = property.paginationPurpose ?? '';
    const purposeKey = [
      ...this.keyPathService.parse(property.specPointer),
      paginationPropertyKey,
      'purpose',
    ];
    const isSideValid =
      purpose === eitherSidePurpose || purpose.endsWith(requestPurposeSuffix) === isRequest;
    const isPlaceValid = (purpose === itemFieldPurpose) === property.isItemField;
    if (!allowed.includes(purpose) || !isSideValid || !isPlaceValid) {
      return [
        this.toFinding(
          'Pagination/UnusedPurposeConfig',
          purposeKey,
          `The purpose ${purpose} is not used here: this scheme's kind, the ${isRequest ? 'request' : 'response'} or this place does not take it.`,
        ),
      ];
    }
    if (seen.includes(purpose)) {
      return [
        this.toFinding(
          'Pagination/DuplicatePurpose',
          purposeKey,
          `The purpose ${purpose} is already given to another field of this scheme.`,
        ),
      ];
    }
    return this.checkPurposeType(property, purpose);
  }

  /** Checks the type `items` and `has_next_page` need. */
  private checkPurposeType(property: IPaginationPropertyModel, purpose: string): IConfigFinding[] {
    const typeKey = [...this.keyPathService.parse(property.specPointer), 'type'];
    const { type } = property;
    if (purpose === 'items' && type.kind !== TypeReferenceKind.array) {
      return [
        this.toFinding(
          'Pagination/UnsupportedItemsSchemaType',
          typeKey,
          'The items field must be an array.',
        ),
      ];
    }
    const isBoolean =
      type.kind === TypeReferenceKind.primitive && type.primitive === PrimitiveKind.boolean;
    if (purpose === 'has_next_page' && !isBoolean) {
      return [
        this.toFinding(
          'Pagination/ExpectedHasNextPageToBeBoolean',
          typeKey,
          'The has_next_page field must be a boolean.',
        ),
      ];
    }
    return [];
  }

  /**
   * Lists each purpose the scheme cannot page without that no field has, one finding apiece, at
   * the fragment that should carry it: `request` for a `*_param`, `response` for the rest. A side
   * with no fields at all is not a config key, so its purposes are located at the scheme.
   */
  private checkRequiredPurposes(
    scheme: IPaginationSchemeModel,
    tokens: readonly string[],
    seen: readonly string[],
  ): IConfigFinding[] {
    return ['items', ...(requiredKindPaginationPurposes.get(scheme.kind) ?? [])]
      .filter((purpose) => !seen.includes(purpose))
      .map((purpose) => {
        const isRequest = purpose.endsWith(requestPurposeSuffix);
        const hasSide =
          (isRequest ? scheme.requestProperties : scheme.responseProperties).length > 0;
        const side = isRequest ? 'request' : 'response';
        return this.toFinding(
          'Pagination/MissingProperty',
          hasSide ? [...tokens, side] : tokens,
          `The ${scheme.kind} scheme ${scheme.name} has no ${side} field tagged ${purpose}, which it needs to page; stainlex does not infer an untagged field's purpose (UNCONFIRMED, D38), so the scheme is not built.`,
          `Tag a ${side} field with x-stainless-pagination-property: { purpose: ${purpose} }.`,
        );
      });
  }

  /**
   * Builds one Error finding.
   *
   * @param code - the finding's catalogue code.
   * @param keyTokens - the config key it is located at.
   * @param message - what is wrong.
   * @param fix - how to fix it, or `null` for no advice.
   * @returns the finding, severity Error.
   */
  private toFinding(
    code: string,
    keyTokens: readonly string[],
    message: string,
    fix: string | null = null,
  ): IConfigFinding {
    return { code, severity: DiagnosticSeverity.error, message, keyTokens, fix };
  }
}
