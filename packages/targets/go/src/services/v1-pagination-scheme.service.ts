import {
  HttpMethod,
  type IMethodModel,
  type IPaginationPropertyModel,
  type IPaginationSchemeModel,
  PaginationKind,
  ParameterLocation,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import {
  type IUnwritableShape,
  type IUnwritableShapeRow,
  toRowShape,
  UnwritableSdkModelException,
} from '@stainlex/writer-kit';

import { goTarget } from '../constants/go-target.constant.js';
import { goMethodRefusalRows as rows } from '../constants/go-method-refusal-rows.constant.js';
import { isWrittenOffsetPage, toV1OffsetPage } from '../constants/go-offset-page.constant.js';
import { GoModelKind } from '../enums/go-model-kind.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type {
  IGoV1PageField,
  IGoV1PageScheme,
  IGoV1PageStruct,
} from '../interfaces/i-go-v1-page-scheme.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';
import type { GoNamingService } from './go-naming.service.js';
import type { V1TypeService } from './v1-type.service.js';

/** The pages v1 writes, each pinned whole, for a refusal that names them. */
const writtenV1Pages =
  "L's forward cursor_id page (L:pagination.go:14-121@008aeaf), K's next-cursor pages (K:pagination.go:13-133, 255-354@4b86a0d) and an offset page with a total";

/** The primitive each pagination purpose must have to be written. */
const purposePrimitives: ReadonlyMap<string, PrimitiveKind> = new Map([
  ['next_cursor_id_param', PrimitiveKind.string],
  ['next_cursor_param', PrimitiveKind.string],
  ['next_cursor_field', PrimitiveKind.string],
  ['cursor_item_id', PrimitiveKind.string],
  ['has_next_page', PrimitiveKind.boolean],
  ['offset_count_param', PrimitiveKind.integer],
  ['offset_total_count_field', PrimitiveKind.integer],
]);

/** The Go type of each primitive a page field holds. */
const goPrimitiveTypes: ReadonlyMap<PrimitiveKind, string> = new Map([
  [PrimitiveKind.string, 'string'],
  [PrimitiveKind.boolean, 'bool'],
  [PrimitiveKind.integer, 'int64'],
]);

/**
 * The placements of each pinned form, matched against a scheme's fields as `<purpose>:<path>`,
 * sorted and joined by commas, a field with no purpose as `holder` (`toPlacement`).
 */
const placements = {
  /** L's request: only the forward id parameter, top level (L:pagination.go:56@008aeaf). */
  cursorIdRequest: /^next_cursor_id_param:[^.,]+$/,
  /** L's response: the top-level items and `has_next_page`, and each item's own id (L:14-17, 54). */
  cursorIdResponse: /^cursor_item_id:[^.,]+,has_next_page:[^.,]+,items:[^.,]+$/,
  /** K's request: only the next-cursor parameter, top level (K:pagination.go:67@4b86a0d). */
  cursorRequest: /^next_cursor_param:[^.,]+$/,
  /** K's response: the items and the next cursor, both top level (K:pagination.go:255-258). */
  cursorResponse: /^items:[^.,]+,next_cursor_field:[^.,]+$/,
  /** K's response with the next cursor in a top-level struct field that holds nothing else (K:13-16, 34-37). */
  nestedCursorResponse: /^holder:([^.,]+),items:[^.,]+,next_cursor_field:\1\.[^.,]+$/,
} as const;

/**
 * Decides which pagination schemes and paged methods the v1 surface writes (task 464-P), and
 * resolves each written scheme to its page.
 *
 * @remarks
 * Every form is sent in the query, with no `continue_on_empty_items`, no header and no top-level
 * array, and holds no field beyond the form's (`placements`). v1 writes the forms a pinned v1 SDK
 * shows whole:
 * - **L's `cursor_id` page** (L:pagination.go:14-121@008aeaf): the items, `has_next_page`, and
 *   each item's own top-level id sent forward as the one request parameter.
 * - **K's next-cursor page** (K:pagination.go:255-354@4b86a0d): the items and a top-level
 *   next-cursor field, with no `has_next_page`, and a top-level parameter.
 * - **K's nested next-cursor page** (K:pagination.go:13-133@4b86a0d): the items and a struct field
 *   holding only the next cursor (`page_info.after`), with a top-level parameter.
 *
 * - **An offset page** (task 1336): the items and a total at the top level, and an integer offset
 *   parameter (`isWrittenOffsetPage`), ported from GG's v2 `OffsetPage`
 *   (GG:packages/pagination/pagination.go:124-186@b5bb6af9) into L's v1 page shape. No pinned v1
 *   SDK shows an offset page, so the v1 form is UNCONFIRMED (task 1310, U-3).
 *
 * Every other scheme is an evidence gap owned by phase 3. That includes a next-cursor field with
 * `has_next_page`, which K shows only without `has_more` and L shows only with `cursor_id`, a
 * request or response field no form names, and a nested item id.
 *
 * **A nested request parameter is refused too.** K sends its `query_options.cursor` as the dotted
 * key (K:pagination.go:289@4b86a0d), but there the method's own param is the object
 * `query_options` (K:providerslack.go:214@4b86a0d), a query object v1 does not write. The SDK model
 * pages a method only when its own param has the leaf's name (`PaginationMatchService`), so the
 * dotted key would follow a first request that sent `cursor`: a form no pin shows.
 */
export class V1PaginationSchemeService {
  /**
   * @param goNamingService - names the page types.
   * @param v1TypeService - names the fields as v1 does and says what a model is written as.
   */
  constructor(
    private readonly goNamingService: GoNamingService,
    private readonly v1TypeService: V1TypeService,
  ) {}

  /**
   * Resolves a scheme to its v1 page.
   *
   * @param scheme - a configured scheme.
   * @param context - the SDK model and its naming, on v1.
   * @returns the page, or `null` when the scheme is in no form v1 writes.
   */
  resolveScheme(scheme: IPaginationSchemeModel, context: IGoTypeContext): IGoV1PageScheme | null {
    if (!this.isPlainScheme(scheme)) {
      return null;
    }
    if (this.isCursorIdForm(scheme)) {
      return this.resolveCursorIdPage(scheme, context);
    }
    if (isWrittenOffsetPage(scheme)) {
      return this.resolveOffsetPage(scheme, context);
    }
    return this.isCursorForm(scheme) ? this.resolveCursorPage(scheme, context) : null;
  }

  /**
   * Resolves every scheme v1 writes, in config order.
   *
   * @param context - the SDK model and its naming, on v1.
   * @returns the pages.
   */
  listPages(context: IGoTypeContext): IGoV1PageScheme[] {
    return context.model.paginationSchemes.flatMap((scheme) => {
      const page = this.resolveScheme(scheme, context);
      return page === null ? [] : [page];
    });
  }

  /**
   * Refuses a v1 paged method that v1 does not write: its scheme in a form no pinned v1 SDK shows
   * whole (phase 3), or a verb or item no pin pages (F23, as on v2).
   *
   * @param resource - the method's resource.
   * @param method - a written method.
   * @param context - the SDK model and its naming.
   * @returns the refusals; none for a method that is not paginated, not on v1, or written.
   */
  listShapes(
    resource: IGoWrittenResource,
    method: IMethodModel,
    context: IGoTypeContext,
  ): IUnwritableShape[] {
    const { pagination } = method;
    if (pagination === null || context.namingContext.surface !== GoSurface.v1) {
      return [];
    }
    const memberPath = `${resource.resourcePath.join('.')}.${method.name}`;
    const subject = `method ${memberPath}: pagination scheme ${pagination.schemeName} on v1`;
    const toShape = (row: IUnwritableShapeRow, description: string): IUnwritableShape =>
      toRowShape(row, {
        description,
        specPointer: method.specPointer,
        configKeyPath: null,
        subject: memberPath,
      });
    const scheme = context.model.paginationSchemes.find(
      ({ name }) => name === pagination.schemeName,
    );
    if (scheme === undefined) {
      return [toShape(rows.paginationScheme, `${subject}, which is not configured`)];
    }
    if (this.resolveScheme(scheme, context) === null) {
      const description = `${subject}, a ${scheme.kind} page in a form no pinned v1 Go SDK shows whole (v1 writes ${writtenV1Pages})`;
      return [toShape(rows.v1PaginationScheme, description)];
    }
    return [
      ...(this.isWrittenItem(pagination.itemType, context)
        ? []
        : [toShape(rows.pageItem, `${subject}, of an item that is not a declared object model`)]),
      ...(method.httpMethod === HttpMethod.get
        ? []
        : [toShape(rows.pageVerb, `${subject}, on a verb other than GET`)]),
    ];
  }

  /** Whether a page's item is a non-nullable declared model v1 writes as a struct. */
  private isWrittenItem(itemType: TypeReference, context: IGoTypeContext): boolean {
    const definition =
      itemType.kind === TypeReferenceKind.model && !itemType.isNullable
        ? this.v1TypeService.findModel(itemType.name, context)
        : undefined;
    return (
      definition !== undefined &&
      this.v1TypeService.resolveModelKind(definition, context) === GoModelKind.object
    );
  }

  /**
   * Whether a scheme sends its cursor in the query, without `continue_on_empty_items`, with no
   * header or top-level-array field, each field of the type its purpose needs.
   */
  private isPlainScheme(scheme: IPaginationSchemeModel): boolean {
    return (
      scheme.paramLocation === ParameterLocation.query &&
      !scheme.continuesOnEmptyItems &&
      [...scheme.requestProperties, ...scheme.responseProperties].every(
        (property) =>
          property.fromHeader === null &&
          !property.isTopLevelArray &&
          this.hasWrittenType(property),
      )
    );
  }

  /** Whether a scheme is L's page (`placements.cursorIdRequest`, `cursorIdResponse`). */
  private isCursorIdForm(scheme: IPaginationSchemeModel): boolean {
    return (
      scheme.kind === PaginationKind.cursorId &&
      placements.cursorIdRequest.test(this.toPlacement(scheme.requestProperties)) &&
      placements.cursorIdResponse.test(this.toPlacement(scheme.responseProperties))
    );
  }

  /**
   * Whether a scheme is one of K's pages, with a top-level parameter: a top-level next cursor
   * (K:255-354) or a nested one (K:13-133).
   */
  private isCursorForm(scheme: IPaginationSchemeModel): boolean {
    const request = this.toPlacement(scheme.requestProperties);
    const response = this.toPlacement(scheme.responseProperties);
    const isWrittenPage =
      placements.cursorResponse.test(response) || placements.nestedCursorResponse.test(response);
    return (
      scheme.kind === PaginationKind.cursor &&
      placements.cursorRequest.test(request) &&
      isWrittenPage
    );
  }

  /** A scheme's fields as `<purpose>:<path>`, sorted and joined, a field with no purpose as `holder`. */
  private toPlacement(properties: readonly IPaginationPropertyModel[]): string {
    return properties
      .map(({ path, paginationPurpose }) => `${paginationPurpose ?? 'holder'}:${path.join('.')}`)
      .sort()
      .join(',');
  }

  /** L's page, which `isCursorIdForm` admitted. */
  private resolveCursorIdPage(
    scheme: IPaginationSchemeModel,
    context: IGoTypeContext,
  ): IGoV1PageScheme {
    return {
      ...this.toPageBase(scheme, null, context),
      hasNextFieldName: this.toFieldName(this.requirePurpose(scheme, 'has_next_page'), context),
      itemCursorFieldName: this.toFieldName(this.requirePurpose(scheme, 'cursor_item_id'), context),
      nextCursorSelector: null,
      cursorStruct: null,
      offset: null,
    };
  }

  /** An offset page, which `isWrittenOffsetPage` admitted: its total is read and its offset sent. */
  private resolveOffsetPage(
    scheme: IPaginationSchemeModel,
    context: IGoTypeContext,
  ): IGoV1PageScheme {
    const total = this.requirePurpose(scheme, 'offset_total_count_field');
    return toV1OffsetPage(this.toPageBase(scheme, null, context), this.toFieldName(total, context));
  }

  /**
   * One of K's pages, which `isCursorForm` admitted: the next cursor on the page
   * (K:pagination.go:255-262@4b86a0d), or in a struct field the page holds, typed
   * `<Page><Field>` (K:pagination.go:13-16, 34-37@4b86a0d).
   */
  private resolveCursorPage(
    scheme: IPaginationSchemeModel,
    context: IGoTypeContext,
  ): IGoV1PageScheme {
    const next = this.requirePurpose(scheme, 'next_cursor_field');
    const [holderWireName, cursorWireName] = next.path;
    const typeName = this.goNamingService.toExportedName(scheme.name, context.namingContext);
    const holderFieldName = this.v1TypeService.toFieldName(
      holderWireName ?? next.wireName,
      context,
    );
    const cursorStruct =
      cursorWireName === undefined
        ? null
        : {
            typeName: `${typeName}${holderFieldName}`,
            fields: [this.toField(next, null, context)],
          };
    return {
      ...this.toPageBase(scheme, cursorStruct, context),
      hasNextFieldName: null,
      itemCursorFieldName: null,
      nextCursorSelector:
        cursorStruct === null
          ? holderFieldName
          : `${holderFieldName}.${this.toFieldName(next, context)}`,
      cursorStruct,
      offset: null,
    };
  }

  /**
   * The page's name, its top-level fields, its items field and its next-cursor parameter: the one
   * request field with a purpose, found by it, not by its place.
   */
  private toPageBase(
    scheme: IPaginationSchemeModel,
    cursorStruct: IGoV1PageStruct | null,
    context: IGoTypeContext,
  ): Pick<IGoV1PageScheme, 'typeName' | 'fields' | 'itemsFieldName' | 'nextParamName'> {
    const pageFields = scheme.responseProperties.filter(
      ({ path, isItemField }) => path.length === 1 && !isItemField,
    );
    const param = scheme.requestProperties.find(
      ({ paginationPurpose }) => paginationPurpose !== null,
    );
    if (param === undefined) {
      throw new UnwritableSdkModelException(
        goTarget,
        `pagination scheme ${scheme.name}`,
        'its cursor parameter',
      );
    }
    return {
      typeName: this.goNamingService.toExportedName(scheme.name, context.namingContext),
      fields: pageFields.map((property) => this.toField(property, cursorStruct, context)),
      itemsFieldName: this.toFieldName(this.requirePurpose(scheme, 'items'), context),
      nextParamName: param.wireName,
    };
  }

  /**
   * The response field of one purpose, which the form check found.
   *
   * @throws UnwritableSdkModelException when it is missing (a form the check missed).
   */
  private requirePurpose(
    scheme: IPaginationSchemeModel,
    purpose: string,
  ): IPaginationPropertyModel {
    const property = scheme.responseProperties.find(
      ({ paginationPurpose }) => paginationPurpose === purpose,
    );
    if (property === undefined) {
      throw new UnwritableSdkModelException(
        goTarget,
        `pagination scheme ${scheme.name}`,
        `its ${purpose} field`,
      );
    }
    return property;
  }

  /**
   * A page field: the items are `[]T`, the struct holder is typed by its struct, the rest by
   * purpose.
   *
   * @throws UnwritableSdkModelException for a field of no type the form check admits.
   */
  private toField(
    property: IPaginationPropertyModel,
    cursorStruct: IGoV1PageStruct | null,
    context: IGoTypeContext,
  ): IGoV1PageField {
    const primitive = purposePrimitives.get(property.paginationPurpose ?? '');
    let goType = primitive === undefined ? undefined : goPrimitiveTypes.get(primitive);
    if (property.paginationPurpose === 'items') {
      goType = '[]T';
    } else if (property.paginationPurpose === null && cursorStruct !== null) {
      goType = cursorStruct.typeName;
    }
    if (goType === undefined) {
      throw new UnwritableSdkModelException(
        goTarget,
        `pagination field ${property.wireName}`,
        'its type',
      );
    }
    return {
      wireName: property.wireName,
      fieldName: this.toFieldName(property, context),
      goType,
      isNullable: property.type.isNullable,
      isRequired: property.isRequired,
    };
  }

  /** A pagination property's Go field name, as v1 names a struct field. */
  private toFieldName(property: IPaginationPropertyModel, context: IGoTypeContext): string {
    return this.v1TypeService.toFieldName(property.wireName, context);
  }

  /**
   * Whether a property has the type its purpose needs: an array of items, a string cursor, a
   * boolean `has_next_page`; a struct holder or any other field is checked by its form.
   */
  private hasWrittenType({ paginationPurpose, type }: IPaginationPropertyModel): boolean {
    if (paginationPurpose === 'items') {
      return type.kind === TypeReferenceKind.array;
    }
    const primitive = purposePrimitives.get(paginationPurpose ?? '');
    return (
      primitive === undefined ||
      (type.kind === TypeReferenceKind.primitive &&
        type.primitive === primitive &&
        type.format === null)
    );
  }
}
