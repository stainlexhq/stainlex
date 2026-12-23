import {
  HttpMethod,
  type IMethodModel,
  type IPaginationPropertyModel,
  type IPaginationSchemeModel,
  PaginationKind,
  ParameterLocation,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import type { IShapeRefusal } from '@stainlex/writer-kit';

import {
  goAutoPagingSuffix,
  goPageMemberNames,
  goPaginationFixedNames,
  goPaginationPackageName,
  goPaginationPackageScope,
} from '../constants/go-pagination.constant.js';
import { goMethodRefusalRows } from '../constants/go-method-refusal-rows.constant.js';
import { listOffsetPageProblems } from '../constants/go-offset-page.constant.js';
import { GoModelKind } from '../enums/go-model-kind.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoDeclaredName } from '../interfaces/i-go-declared-name.js';
import type {
  IGoPageField,
  IGoPagedTypes,
  IGoPageScheme,
  IGoPageSchemeResolution,
} from '../interfaces/i-go-page-scheme.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { GoNamingService } from './go-naming.service.js';
import type { GoTypeService } from './go-type.service.js';
import type { ResponseTypeService } from './response-type.service.js';

/** The response purposes a page holds besides its items and `has_next_page`. */
const cursorFieldPurposes: readonly string[] = ['next_cursor_field', 'previous_cursor_field'];

/**
 * Decides which pagination schemes and paged methods the Go writer writes, and names their types.
 *
 * @remarks
 * Written: a v2 `cursor` scheme whose next-page parameter is a query string, whose response holds
 * the items, `has_next_page` and one or two string cursors at the top level, and which stops on an
 * empty page. That is all three of A's page types (`Page`, with its previous cursor, `TokenPage` and
 * `PageCursor`: A:packages/pagination/pagination.go:21-350@80df704). An `offset` scheme with the
 * items, a total and an integer offset parameter is GG's `OffsetPage`
 * (GG:packages/pagination/pagination.go:124-186@b5bb6af9, task 1336). No pin shows another form on
 * v2. Refused, each by name: every other page kind (L's `cursor_id` and `fake_page` are v1,
 * L:pagination.go:14-225@008aeaf), a body parameter, `continue_on_empty_items`, and any nested,
 * per-item, header or top-level-array field. v1 pages are `V1PaginationSchemeService`'s
 * (task 464-P). The type's name is
 * the scheme's name in PascalCase; the rule is UNCONFIRMED (go-observed item 10).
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
    const items = this.findResponse(scheme, 'items');
    if (problems.length > 0 || items === undefined) {
      return { page: null, problems };
    }
    const toName = (wireName: string): string =>
      this.goNamingService.toExportedName(wireName, context.namingContext);
    const base = {
      typeName: toName(scheme.name),
      fields: scheme.responseProperties.map((property) => this.toField(property, toName)),
      itemsFieldName: toName(items.wireName),
    };
    const page =
      scheme.kind === PaginationKind.offset
        ? this.toOffsetPage(scheme, base, toName)
        : this.toCursorPage(scheme, base, toName);
    return { page, problems };
  }

  /** A cursor page (A's three), or `null` when a field its next request needs is missing. */
  private toCursorPage(
    scheme: IPaginationSchemeModel,
    base: Pick<IGoPageScheme, 'typeName' | 'fields' | 'itemsFieldName'>,
    toName: (wireName: string) => string,
  ): IGoPageScheme | null {
    const hasNext = this.findResponse(scheme, 'has_next_page');
    const next = this.findResponse(scheme, 'next_cursor_field');
    const nextParam = this.findRequest(scheme, 'next_cursor_param');
    if (hasNext === undefined || next === undefined || nextParam === undefined) {
      return null;
    }
    const previous = this.findResponse(scheme, 'previous_cursor_field');
    const previousParam = this.findRequest(scheme, 'previous_cursor_param');
    return {
      ...base,
      hasNextFieldName: toName(hasNext.wireName),
      next: { fieldName: toName(next.wireName), paramName: nextParam.wireName },
      previous:
        previous === undefined || previousParam === undefined
          ? null
          : { fieldName: toName(previous.wireName), paramName: previousParam.wireName },
      offset: null,
    };
  }

  /**
   * An offset page (GG:packages/pagination/pagination.go:124-186@b5bb6af9, task 1336), which
   * `listOffsetPageProblems` admitted, or `null` when its parameter or total is missing.
   */
  private toOffsetPage(
    scheme: IPaginationSchemeModel,
    base: Pick<IGoPageScheme, 'typeName' | 'fields' | 'itemsFieldName'>,
    toName: (wireName: string) => string,
  ): IGoPageScheme | null {
    const param = this.findRequest(scheme, 'offset_count_param');
    const total = this.findResponse(scheme, 'offset_total_count_field');
    if (param === undefined || total === undefined) {
      return null;
    }
    return {
      ...base,
      hasNextFieldName: null,
      next: null,
      previous: null,
      offset: { paramName: param.wireName, totalFieldName: toName(total.wireName) },
    };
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
    const { itemType } = pagination;
    const isWrittenItem =
      itemType.kind === TypeReferenceKind.model &&
      !itemType.isNullable &&
      this.isObjectModel(itemType.name, context);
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
      ...(isWrittenItem ? [] : [{ row: goMethodRefusalRows.pageItem }]),
      ...(method.httpMethod === HttpMethod.get ? [] : [{ row: goMethodRefusalRows.pageVerb }]),
    ];
  }

  /**
   * Names the types a paged method returns.
   *
   * @param method - a paginated method `listUnwrittenMethodParts` let through.
   * @param context - the SDK model and its naming.
   * @returns the page, the auto-pager and its constructor, qualified by the package.
   */
  toPagedTypes(method: IMethodModel, context: IGoTypeContext): IGoPagedTypes {
    const typeName = this.goNamingService.toExportedName(
      method.pagination?.schemeName ?? '',
      context.namingContext,
    );
    const itemType = method.pagination?.itemType;
    const itemName = itemType?.kind === TypeReferenceKind.model ? itemType.name : '';
    const item = this.goTypeService.qualifyModelName(itemName, itemName, context);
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
      ...pages.flatMap(({ typeName, fields }) => {
        const source = `pagination scheme ${typeName}`;
        const members = [...fields.map(({ fieldName }) => fieldName), ...goPageMemberNames];
        return [
          ...[typeName, `${typeName}AutoPager`, `New${typeName}AutoPager`].map((name) => ({
            scope: goPaginationPackageScope,
            name,
            source,
          })),
          ...members.map((name) => ({ scope: `type ${typeName}`, name, source })),
        ];
      }),
    ];
  }

  /**
   * What is wrong with a scheme's kind, location and fields: a cursor page's by A's forms, an offset
   * page's by GG's (`listOffsetPageProblems`), and any other kind as not written.
   */
  private listSchemeProblems(scheme: IPaginationSchemeModel): string[] {
    const isOffset = scheme.kind === PaginationKind.offset;
    const fieldProblems = [...scheme.responseProperties, ...scheme.requestProperties]
      .filter(
        ({ path, isItemField, fromHeader, isTopLevelArray }) =>
          path.length > 1 || isItemField || fromHeader !== null || isTopLevelArray,
      )
      .map(
        ({ wireName }) =>
          `field ${wireName} is nested, per item, from a header or a top-level array`,
      );
    return [
      ...(scheme.kind === PaginationKind.cursor || isOffset
        ? []
        : [`a page of kind ${scheme.kind} is not written`]),
      ...(scheme.paramLocation === ParameterLocation.query
        ? []
        : ['next-page parameters sent in the body']),
      ...(scheme.continuesOnEmptyItems ? ['continue_on_empty_items'] : []),
      ...(isOffset ? [] : this.listCursorFieldProblems(scheme)),
      ...fieldProblems,
      ...(isOffset ? listOffsetPageProblems(scheme) : this.listFieldTypeProblems(scheme)),
    ];
  }

  /** A cursor page's missing `has_next_page`, and a previous cursor without its parameter or the reverse. */
  private listCursorFieldProblems(scheme: IPaginationSchemeModel): string[] {
    const hasPreviousField = this.findResponse(scheme, 'previous_cursor_field') !== undefined;
    const hasPreviousParam = this.findRequest(scheme, 'previous_cursor_param') !== undefined;
    return [
      ...(this.findResponse(scheme, 'has_next_page') === undefined
        ? ['no has_next_page field']
        : []),
      ...(hasPreviousField === hasPreviousParam
        ? []
        : ['a previous cursor field without its parameter, or the reverse']),
    ];
  }

  /** The fields whose type or purpose no pin shows: items an array, cursors strings, has_next_page a boolean. */
  private listFieldTypeProblems(scheme: IPaginationSchemeModel): string[] {
    const responseProblems = scheme.responseProperties
      .filter((property) => !this.isWrittenResponseField(property))
      .map(
        ({ wireName, paginationPurpose, type }) =>
          `field ${wireName} of purpose ${paginationPurpose ?? 'none'} and type ${this.describeType(type)}`,
      );
    const requestProblems = scheme.requestProperties
      .filter(({ paginationPurpose }) => paginationPurpose?.endsWith('_cursor_param') === true)
      .filter(({ type }) => this.goTypeService.toPrimitiveType(type) !== 'string')
      .map(({ wireName }) => `cursor parameter ${wireName} that is not a string`);
    return [...responseProblems, ...requestProblems];
  }

  /** A type's kind for a refusal, a primitive by its own name. */
  private describeType(type: IPaginationPropertyModel['type']): string {
    return type.kind === TypeReferenceKind.primitive ? type.primitive : type.kind;
  }

  /** Whether a response field is one a pin shows, by its purpose and type. */
  private isWrittenResponseField(property: IPaginationPropertyModel): boolean {
    const goType = this.goTypeService.toPrimitiveType(property.type);
    const purpose = property.paginationPurpose ?? '';
    return (
      (purpose === 'items' && property.type.kind === TypeReferenceKind.array) ||
      (purpose === 'has_next_page' && goType === 'bool') ||
      (cursorFieldPurposes.includes(purpose) && goType === 'string')
    );
  }

  private findResponse(
    scheme: IPaginationSchemeModel,
    purpose: string,
  ): IPaginationPropertyModel | undefined {
    return scheme.responseProperties.find(({ paginationPurpose }) => paginationPurpose === purpose);
  }

  private findRequest(
    scheme: IPaginationSchemeModel,
    purpose: string,
  ): IPaginationPropertyModel | undefined {
    return scheme.requestProperties.find(({ paginationPurpose }) => paginationPurpose === purpose);
  }

  /** A response property as a page field: the items are the page's type parameter `T` in a list. */
  private toField(
    property: IPaginationPropertyModel,
    toName: (wireName: string) => string,
  ): IGoPageField {
    return {
      wireName: property.wireName,
      fieldName: toName(property.wireName),
      goType:
        property.paginationPurpose === 'items'
          ? '[]T'
          : (this.goTypeService.toPrimitiveType(property.type) ?? ''),
      isNullable: property.type.isNullable,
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
