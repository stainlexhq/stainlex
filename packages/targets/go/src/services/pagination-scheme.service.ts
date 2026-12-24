import {
  type IMethodModel,
  type IPaginationPropertyModel,
  type IPaginationSchemeModel,
  PaginationKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { type IShapeRefusal, UnwritableSdkModelException } from '@stainlex/writer-kit';

import {
  goAutoPagingSuffix,
  goPaginationFixedNames,
  goPaginationPackageName,
  goPaginationPackageScope,
  listPageDeclaredNames,
} from '../constants/go-pagination.constant.js';
import { goMethodRefusalRows } from '../constants/go-method-refusal-rows.constant.js';
import {
  describeRefusedPageVerb,
  listCursorFieldProblems,
  listCursorTypeProblems,
  isWrittenPageVerb,
} from '../constants/go-cursor-page.constant.js';
import { listOffsetPageProblems } from '../constants/go-offset-page.constant.js';
import {
  findPagePurpose,
  listHeaderAndArrayProblems,
  listLocationAndContinueProblems,
  toHeaderIntegers,
} from '../constants/go-page-field.constant.js';
import {
  isPageHolder,
  listNestedFieldProblems,
  toLeafScheme,
  toPageStruct,
} from '../constants/go-page-holder.constant.js';
import { listPageNumberPageProblems } from '../constants/go-page-number-page.constant.js';
import { goTarget } from '../constants/go-target.constant.js';
import { findPageItemObject } from '../constants/go-method-result.constant.js';
import { toPageNavigation } from '../constants/go-page-navigation.constant.js';
import { GoModelKind } from '../enums/go-model-kind.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoDeclaredName } from '../interfaces/i-go-declared-name.js';
import type {
  IGoPageField,
  IGoPagedTypes,
  IGoPageScheme,
  IGoPageSchemeResolution,
  IGoPageStruct,
} from '../interfaces/i-go-page-scheme.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { GoNamingService } from './go-naming.service.js';
import type { GoTypeService } from './go-type.service.js';
import type { ResponseTypeService } from './response-type.service.js';

/** Why an object page item no model declares is refused: v2 does not write its own response struct. */
const unwrittenItemStructReason =
  'pagination of an object item whose own response struct v2 does not write (an unwritten field or composition)';

/** The page kinds v2 writes, each through its kind's module (`toPageNavigation`). */
const writtenKinds: readonly PaginationKind[] = [
  PaginationKind.cursor,
  PaginationKind.cursorId,
  PaginationKind.cursorUrl,
  PaginationKind.fakePage,
  PaginationKind.offset,
  PaginationKind.pageNumber,
];

/**
 * Decides which pagination schemes and paged methods the Go writer writes on v2, and names their
 * types.
 *
 * @remarks
 * Written, each sent in the query and stopping on an empty page:
 * - a `cursor` scheme with one or two string cursors at the top level, with or without
 *   `has_next_page`: A's three page types (`Page`, with its previous cursor, `TokenPage` and
 *   `PageCursor`: A:packages/pagination/pagination.go:21-350@80df704) and GG's `CursorPageWaap`
 *   (GG:packages/pagination/pagination.go:24-77@b5bb6af9, task 1390);
 * - a `cursor_id` scheme: OG's `CursorPage` (OG:packages/pagination/pagination.go:119-157@a157b3db,
 *   PG-8, task 1391), paging forward only; a previous parameter is a plain method parameter (PG-2);
 * - a `cursor_url` scheme whose next URL is a top-level field: SG's `CursorURLPage`
 *   (SG:packages/pagination/pagination.go:22-75@16d4fcb9, task 1392);
 * - a `page_number` scheme, sending the request's page plus one, with or without a current page and
 *   a total field (GG:packages/pagination/pagination.go:560-604@b5bb6af9; XG:43-77,
 *   387-425@f400f98a, task 1393);
 * - a `fake_page` scheme: OG's `Page`, which never asks for a next page
 *   (OG:packages/pagination/pagination.go:22-60@a157b3db, PG-8, task 1394);
 * - an `offset` scheme with the items, a total and an integer offset parameter: GG's `OffsetPage`
 *   (GG:124-186, task 1336).
 *
 * A field read from a header is no struct field: `GetNextPage` reads it from the response (RG:44,
 * corroboration, PG-9; task 1396), and a top-level-array response's items are tagged
 * `json:",inline"` (GG:756-757). A field nested one level is held in a struct `<Page><Holder>`
 * (GG:961-975; task 1397), generic when it holds the items (CG:17-36@08b721e2, v1; on v2
 * UNCONFIRMED, U-45), and read through it. A response field of no purpose that is a plain primitive is
 * declared and never read, as OG's `Page` declares `Object`
 * (OG:packages/pagination/pagination.go:22-34@a157b3db, `isUnreadPageField`, task 1378). A
 * forward-only cursor may be sent in the body with `option.WithJSONSet` (PG-4, UNCONFIRMED on v2, U-35), on any verb, and may page past empty pages (MG,
 * PG-3; task 1398). Refused, each by name: every other page kind, a body parameter or
 * `continue_on_empty_items` `listLocationAndContinueProblems` refuses, a nested field `listNestedFieldProblems` refuses, and a
 * header or top-level-array field `listHeaderAndArrayProblems` refuses. v1 pages
 * are `V1PaginationSchemeService`'s (task 464-P). The type's name is the scheme's name in
 * PascalCase; the rule is UNCONFIRMED (go-observed item 10).
 */
export class PaginationSchemeService {
  /**
   * @param goNamingService - names the page types and their fields.
   * @param goTypeService - types the fields and qualifies the item.
   * @param responseTypeService - says whether the item is a written object model.
   */
  constructor(
    private readonly goNamingService: GoNamingService,
    private readonly goTypeService: GoTypeService,
    private readonly responseTypeService: ResponseTypeService,
  ) {}

  /**
   * Resolves a scheme to its page, or says why it is not written.
   *
   * @param scheme - a configured scheme.
   * @param context - the SDK model and its naming.
   * @returns the resolution.
   */
  resolveScheme(scheme: IPaginationSchemeModel, context: IGoTypeContext): IGoPageSchemeResolution {
    const problems = this.listSchemeProblems(scheme);
    const items = findPagePurpose(scheme.responseProperties, 'items');
    if (problems.length > 0 || items === undefined) {
      return { page: null, problems };
    }
    const toName = (wireName: string): string =>
      this.goNamingService.toExportedName(wireName, context.namingContext);
    const hasNext = findPagePurpose(scheme.responseProperties, 'has_next_page');
    const navigation = toPageNavigation(scheme, toName);
    const typeName = toName(scheme.name);
    const structs = scheme.responseProperties
      .filter((property) => isPageHolder(property, scheme))
      .map((holder) =>
        toPageStruct(scheme, holder, `${typeName}${toName(holder.wireName)}`, (property) =>
          this.toField(property, [], typeName, toName),
        ),
      );
    const page =
      navigation === null
        ? null
        : {
            typeName,
            fields: scheme.responseProperties
              .filter(
                ({ path, isItemField, fromHeader }) =>
                  path.length === 1 && !isItemField && fromHeader === null,
              )
              .map((property) => this.toField(property, structs, typeName, toName)),
            itemsFieldName: items.path.map(toName).join('.'),
            hasNextFieldName: hasNext === undefined ? null : toName(hasNext.wireName),
            structs,
            continuesOnEmptyItems: scheme.continuesOnEmptyItems,
            headerIntegers: toHeaderIntegers(scheme, toName),
            navigation,
          };
    return { page, problems };
  }

  /**
   * Resolves every written scheme, in config order.
   *
   * @param context - the SDK model and its naming.
   * @returns the pages of the schemes that resolve.
   */
  listPages(context: IGoTypeContext): IGoPageScheme[] {
    return context.model.paginationSchemes.flatMap((scheme) => {
      const { page } = this.resolveScheme(scheme, context);
      return page === null ? [] : [page];
    });
  }

  /**
   * Lists what a paginated method has that the writer does not write.
   *
   * @param method - a written method.
   * @param context - the SDK model and its naming.
   * @returns the refusals, each through its registry row; empty for a method that is not
   *   paginated, that is written, or that is on v1 (`V1PaginationSchemeService.listShapes` decides
   *   those).
   */
  listUnwrittenMethodParts(method: IMethodModel, context: IGoTypeContext): IShapeRefusal[] {
    const { pagination } = method;
    if (pagination === null || context.namingContext.surface === GoSurface.v1) {
      return [];
    }
    const scheme = context.model.paginationSchemes.find(
      ({ name }) => name === pagination.schemeName,
    );
    return [
      ...(scheme === undefined
        ? [
            {
              row: goMethodRefusalRows.paginationScheme,
              reason: `pagination scheme ${pagination.schemeName}, which is not configured`,
            },
          ]
        : this.resolveScheme(scheme, context).problems.map((problem) => ({
            row: goMethodRefusalRows.paginationScheme,
            reason: `pagination scheme ${scheme.name}: ${problem}`,
          }))),
      ...this.listItemRefusals(method, pagination.itemType, context),
      ...(isWrittenPageVerb(method, scheme)
        ? []
        : [
            {
              row: goMethodRefusalRows.pageVerb,
              reason: `pagination on ${describeRefusedPageVerb(scheme)}`,
            },
          ]),
    ];
  }

  /**
   * Refuses a page's item unless it is a non-nullable declared object model, or an object no model
   * declares that v2 writes as the method's own response struct (`findPageItemObject`,
   * `ResponseTypeService.toMethodResponse`; A:betaskill.go:76, 215@80df704), each with its reason.
   */
  private listItemRefusals(
    method: IMethodModel,
    itemType: TypeReference,
    context: IGoTypeContext,
  ): IShapeRefusal[] {
    if (findPageItemObject(method) !== null) {
      return this.responseTypeService.toMethodResponse(method, context) === null
        ? [{ row: goMethodRefusalRows.pageItem, reason: unwrittenItemStructReason }]
        : [];
    }
    const isWritten =
      itemType.kind === TypeReferenceKind.model &&
      !itemType.isNullable &&
      this.isObjectModel(itemType.name, context);
    return isWritten ? [] : [{ row: goMethodRefusalRows.pageItem }];
  }

  /**
   * Names the types a paged method returns: of a declared model's items, or of the method's own
   * response struct for an item no model declares (`findPageItemObject`), as
   * `pagination.CursorPage[ExternalBankAccountListResponse]` (L:externalbankaccount.go:76@008aeaf)
   * and `pagination.PageCursor[BetaSkillListResponse]` (A:betaskill.go:76@80df704).
   *
   * @param method - a paginated method `listUnwrittenMethodParts` let through.
   * @param context - the SDK model and its naming.
   * @returns the page, the auto-pager and its constructor, qualified by the package.
   * @throws UnwritableSdkModelException when the method's own response struct has no name (a
   *   missed shape).
   */
  toPagedTypes(method: IMethodModel, context: IGoTypeContext): IGoPagedTypes {
    const typeName = this.goNamingService.toExportedName(
      method.pagination?.schemeName ?? '',
      context.namingContext,
    );
    const itemType = method.pagination?.itemType;
    const item =
      itemType?.kind === TypeReferenceKind.model
        ? this.goTypeService.qualifyModelName(itemType.name, itemType.name, context)
        : this.goNamingService.resolveMethodResponseTypeName(
            method,
            context.model,
            context.namingContext,
          );
    if (item === null) {
      throw new UnwritableSdkModelException(goTarget, `method ${method.name}`, 'its page item');
    }
    const qualified = `${goPaginationPackageName}.${typeName}`;
    return {
      pageType: `${qualified}[${item}]`,
      autoPagerType: `${qualified}AutoPager[${item}]`,
      autoPagerConstructor: `${goPaginationPackageName}.New${typeName}AutoPager`,
    };
  }

  /**
   * Names a paged method's auto-paging twin: the method's name and `AutoPaging`
   * (A:messagebatch.go:105@80df704; K:user.go:169@4b86a0d). Every pin names a paged `list`
   * or `list_*` method; the twin of a paged method named otherwise is UNCONFIRMED.
   *
   * @param method - a paginated method.
   * @param context - the SDK model and its naming.
   * @returns for example `ListAutoPaging`.
   */
  toAutoPagingMethodName(method: IMethodModel, context: IGoTypeContext): string {
    const methodName = this.goNamingService.toMethodName(method.name, context.namingContext);
    return `${methodName}${goAutoPagingSuffix}`;
  }

  /**
   * Lists the names the pagination package declares, for the name-clash check: each page type, its
   * auto-pager and constructor, the aliases, and each page's members.
   *
   * @param context - the SDK model and its naming.
   * @returns the names; none when no scheme is written.
   */
  listDeclaredNames(context: IGoTypeContext): IGoDeclaredName[] {
    const pages = this.listPages(context);
    if (pages.length === 0) {
      return [];
    }
    return [
      ...goPaginationFixedNames.map((name) => ({
        scope: goPaginationPackageScope,
        name,
        source: 'the page file',
      })),
      ...listPageDeclaredNames(pages),
    ];
  }

  /** What a scheme's kind's module refuses of its fields: an offset's, a page number's, or a cursor's. */
  private listKindProblems(scheme: IPaginationSchemeModel): string[] {
    if (scheme.kind === PaginationKind.offset) {
      return listOffsetPageProblems(scheme);
    }
    return scheme.kind === PaginationKind.pageNumber
      ? listPageNumberPageProblems(scheme)
      : listCursorTypeProblems(scheme, (type) => this.goTypeService.toPrimitiveType(type));
  }

  /**
   * What is wrong with a scheme's kind, location and fields: a cursor page's by A's forms, an offset
   * page's by GG's (`listOffsetPageProblems`), and any other kind as not written.
   */
  private listSchemeProblems(scheme: IPaginationSchemeModel): string[] {
    const isOffset = scheme.kind === PaginationKind.offset;
    const leafScheme = toLeafScheme(scheme);
    return [
      ...(writtenKinds.includes(scheme.kind)
        ? []
        : [`a page of kind ${scheme.kind} is not written`]),
      ...listLocationAndContinueProblems(scheme),
      ...(isOffset ? [] : listCursorFieldProblems(scheme)),
      ...listNestedFieldProblems(scheme),
      ...listHeaderAndArrayProblems(scheme),
      ...this.listKindProblems(leafScheme),
    ];
  }

  /**
   * A response property as a page or struct field: the items are the page's type parameter `T` in
   * a list, a holder is typed by its struct, the rest by their primitive.
   */
  private toField(
    property: IPaginationPropertyModel,
    structs: readonly IGoPageStruct[],
    typeName: string,
    toName: (wireName: string) => string,
  ): IGoPageField {
    const struct = structs.find(
      (candidate) => candidate.typeName === `${typeName}${toName(property.wireName)}`,
    );
    let goType = this.goTypeService.toPrimitiveType(property.type) ?? '';
    if (property.paginationPurpose === 'items') {
      goType = '[]T';
    } else if (struct !== undefined) {
      goType = `${struct.typeName}${struct.isGeneric ? '[T]' : ''}`;
    }
    return {
      wireName: property.wireName,
      fieldName: toName(property.wireName),
      goType,
      isNullable: property.type.isNullable,
      isRequired: property.isRequired,
      isInline: property.isTopLevelArray,
    };
  }

  /** Whether a name is a declared object model v2 writes. */
  private isObjectModel(name: string, context: IGoTypeContext): boolean {
    const definition = this.responseTypeService.findModel(name, context);
    return (
      definition !== undefined &&
      this.responseTypeService.toModelKind(definition, context) === GoModelKind.object
    );
  }
}
