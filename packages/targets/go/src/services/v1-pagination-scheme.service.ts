import {
  type IMethodModel,
  type IPaginationPropertyModel,
  type IPaginationSchemeModel,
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
import { findPageItemObject } from '../constants/go-method-result.constant.js';
import { goMethodRefusalRows as rows } from '../constants/go-method-refusal-rows.constant.js';
import { isV1CursorIdPage } from '../constants/go-cursor-id-page.constant.js';
import {
  describeRefusedPageVerb,
  isV1CursorPage,
  isWrittenPageVerb,
} from '../constants/go-cursor-page.constant.js';
import { isV1CursorUrlPage } from '../constants/go-cursor-url-page.constant.js';
import { isV1FakePage } from '../constants/go-fake-page.constant.js';
import { isWrittenOffsetPage } from '../constants/go-offset-page.constant.js';
import {
  findPagePurpose,
  isUnreadPageField,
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
import { isV1PageNumberPage } from '../constants/go-page-number-page.constant.js';
import { toPageNavigation } from '../constants/go-page-navigation.constant.js';
import { listPageDeclaredNames } from '../constants/go-pagination.constant.js';
import { describeNameCollisions } from '../constants/go-name-collision.constant.js';
import { GoModelKind } from '../enums/go-model-kind.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoNameCollision } from '../interfaces/i-go-name-collision.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { IGoPageField, IGoPageScheme, IGoPageStruct } from '../interfaces/i-go-page-scheme.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';
import type { GoNamingService } from './go-naming.service.js';
import type { V1TypeService } from './v1-type.service.js';

/** The pages v1 writes, each pinned whole, for a refusal that names them. */
const writtenV1Pages =
  "L's forward cursor_id page (L:pagination.go:14-121@008aeaf), K's next-cursor pages (K:pagination.go:13-133, 255-354@4b86a0d) and an offset page with a total";

/** The primitive each pagination purpose must have to be written. */
const purposePrimitives: ReadonlyMap<string, PrimitiveKind> = new Map([
  ['next_cursor_id_param', PrimitiveKind.string],
  ['previous_cursor_id_param', PrimitiveKind.string],
  ['next_cursor_param', PrimitiveKind.string],
  ['next_cursor_field', PrimitiveKind.string],
  ['previous_cursor_param', PrimitiveKind.string],
  ['previous_cursor_field', PrimitiveKind.string],
  ['cursor_item_id', PrimitiveKind.string],
  ['cursor_url_field', PrimitiveKind.string],
  ['has_next_page', PrimitiveKind.boolean],
  ['offset_count_param', PrimitiveKind.integer],
  ['offset_total_count_field', PrimitiveKind.integer],
  ['offset_count_start_field', PrimitiveKind.integer],
  ['page_number_param', PrimitiveKind.integer],
  ['current_page_number_field', PrimitiveKind.integer],
  ['total_page_count_field', PrimitiveKind.integer],
]);

/** Each kind module's check of the forms v1 writes, one per kind. */
const v1PageForms: ReadonlyArray<(scheme: IPaginationSchemeModel) => boolean> = [
  isV1CursorPage,
  isV1CursorIdPage,
  isV1CursorUrlPage,
  isV1PageNumberPage,
  isV1FakePage,
  isWrittenOffsetPage,
];

/** The Go type of each primitive a page field holds. */
const goPrimitiveTypes: ReadonlyMap<PrimitiveKind, string> = new Map([
  [PrimitiveKind.string, 'string'],
  [PrimitiveKind.boolean, 'bool'],
  [PrimitiveKind.integer, 'int64'],
]);

/**
 * Decides which pagination schemes and paged methods the v1 surface writes (task 464-P), and
 * resolves each written scheme to its page.
 *
 * @remarks
 * Every form is sent in the query but a forward-only cursor, which may be sent in the body and page
 * past empty pages (`listLocationAndContinueProblems`, task 1398); a form has no header and no top-level
 * array but those `listHeaderAndArrayProblems` admits, and holds no field beyond the form's (each kind's module checks its placements). v1 writes the forms a pinned v1 SDK
 * shows whole:
 * - **L's `cursor_id` page** (L:pagination.go:14-121@008aeaf): the items, `has_next_page`, and
 *   each item's own top-level id sent forward as the one request parameter.
 * - **K's next-cursor page** (K:pagination.go:255-354@4b86a0d): the items and a top-level
 *   next-cursor field, and a top-level parameter. With `has_next_page` it is checked as L checks
 *   it, after its empty-page stop (L:pagination.go:42-46@008aeaf, composed with K's lines,
 *   task 1390, PG-7, UNCONFIRMED, U-30); a previous cursor field and parameter are declared and never
 *   sent, after SL's empty-page stop (SL:pagination.go:1123-1162, 1154-1156@ae48daa2, PG-2).
 * - **Nested fields** (task 1397): each form's fields may sit one level down in a holder, a struct
 *   `<Page><Holder>` as K's `page_info` (K:pagination.go:13-133@4b86a0d) and CG's `result_info`
 *   (CG:packages/pagination/pagination.go:312-369@08b721e2), generic when it holds the items (CG's
 *   `result`, CG:17-110); each form's check reads them at their leaf (`toLeafScheme`).
 *
 * - **A `cursor_url` page** (task 1392): the items and a top-level next URL, SG's v2 lines
 *   (SG:packages/pagination/pagination.go:22-75@16d4fcb9) in L's v1 page shape; no v1 pin shows
 *   the kind (PG-7, UNCONFIRMED, U-29).
 * - **A `page_number` page** (task 1393): DG's request page plus one
 *   (DG:packages/pagination/pagination.go:16-54@9734396e); with a current page or a total field,
 *   XG's v2 lines in L's v1 shape (PG-7, UNCONFIRMED, U-31).
 * - **A `fake_page` page** (task 1394): FG's `SinglePage`
 *   (FG:packages/pagination/pagination.go:15-50@088c68e8), with L's `has_next_page` check when the
 *   scheme has one (L:123-160@008aeaf).
 * - **An offset page** (tasks 1336, 1395): the items and an integer offset parameter, with a
 *   total or none, and the page's own offset field or the request's (`isWrittenOffsetPage`). With
 *   no total: SL's (SL:packages/pagination/pagination.go:14-60@ae48daa2); with a start field and a
 *   total: FG's (FG:211-255@088c68e8); with the request's offset and a total: composed from SL's
 *   request offset (SL:44-52) and FG's total stop (FG:248) (U-3).
 *
 * A response field of no purpose that is a plain primitive is declared and never read, at the top
 * level or in a holder, as CG's `Count` and `PerPage`
 * (CG:packages/pagination/pagination.go:312-327@08b721e2, `isUnreadPageField`, task 1378). Every
 * other scheme is an evidence gap owned by phase 3. That includes a request field or another
 * response field no form names, and a nested item id.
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
  resolveScheme(scheme: IPaginationSchemeModel, context: IGoTypeContext): IGoPageScheme | null {
    const leafScheme = toLeafScheme(scheme);
    const isWrittenForm = v1PageForms.some((isPageForm) => isPageForm(leafScheme));
    const items = findPagePurpose(scheme.responseProperties, 'items');
    if (!this.isPlainScheme(scheme) || !isWrittenForm || items === undefined) {
      return null;
    }
    const toName = (wireName: string): string => this.v1TypeService.toFieldName(wireName, context);
    const navigation = toPageNavigation(scheme, toName);
    if (navigation === null) {
      return null;
    }
    const typeName = this.goNamingService.toExportedName(scheme.name, context.namingContext);
    const structs = scheme.responseProperties
      .filter((property) => isPageHolder(property, scheme))
      .map((holder) =>
        toPageStruct(scheme, holder, `${typeName}${toName(holder.wireName)}`, (property) =>
          this.toField(property, [], typeName, toName),
        ),
      );
    const hasNext = findPagePurpose(scheme.responseProperties, 'has_next_page');
    return {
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
  }

  /**
   * Describes each name the v1 pages declare twice in package `pagination` or in one page or
   * struct, as v2's check does (`listPageDeclaredNames`: each page, its auto-pager and constructor,
   * each holder struct, and their members; review of task 1397, I-2). No other v1 declaration is in
   * that package, so the check stands apart from `NameCollisionService.listV1Collisions`.
   *
   * @param context - the SDK model and its naming, on v1.
   * @returns one description per clashing name, in first-declaration order.
   */
  listCollisions(context: IGoTypeContext): IGoNameCollision[] {
    return describeNameCollisions(listPageDeclaredNames(this.listPages(context)));
  }

  /**
   * Resolves every scheme v1 writes, in config order.
   *
   * @param context - the SDK model and its naming, on v1.
   * @returns the pages.
   */
  listPages(context: IGoTypeContext): IGoPageScheme[] {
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
    const itemProblem = this.findItemProblem(method, pagination.itemType, context);
    return [
      ...(itemProblem === null ? [] : [toShape(rows.pageItem, `${subject}, ${itemProblem}`)]),
      ...(isWrittenPageVerb(method, scheme)
        ? []
        : [toShape(rows.pageVerb, `${subject}, on ${describeRefusedPageVerb(scheme)}`)]),
    ];
  }

  /**
   * Says why v1 does not write a page's item: it writes a non-nullable declared model it writes as
   * a struct, and an object no model declares that it writes as the method's own response struct
   * (`findPageItemObject`, `V1InlineObjectService.toMethodResponse`;
   * L:externalbankaccount.go:76, 926@008aeaf).
   *
   * @param method - a paginated method.
   * @param itemType - its page's item.
   * @param context - the SDK model and its naming.
   * @returns the reason, or `null` when the item is written.
   */
  private findItemProblem(
    method: IMethodModel,
    itemType: TypeReference,
    context: IGoTypeContext,
  ): string | null {
    if (findPageItemObject(method) !== null) {
      return this.v1TypeService.v1InlineObjectService.toMethodResponse(method, context) === null
        ? 'of an object item whose own response struct v1 does not write (an unwritten field or composition)'
        : null;
    }
    const definition =
      itemType.kind === TypeReferenceKind.model && !itemType.isNullable
        ? this.v1TypeService.findModel(itemType.name, context)
        : undefined;
    const isWritten =
      definition !== undefined &&
      this.v1TypeService.resolveModelKind(definition, context) === GoModelKind.object;
    return isWritten ? null : 'of an item that is not a declared object model';
  }

  /**
   * Whether a scheme's location and `continue_on_empty_items` are written
   * (`listLocationAndContinueProblems`), its nested, header and top-level-array fields too, and each field is
   * of the type its purpose needs.
   */
  private isPlainScheme(scheme: IPaginationSchemeModel): boolean {
    return (
      listLocationAndContinueProblems(scheme).length === 0 &&
      listNestedFieldProblems(scheme).length === 0 &&
      listHeaderAndArrayProblems(scheme).length === 0 &&
      [...scheme.requestProperties, ...scheme.responseProperties].every((property) =>
        this.hasWrittenType(property),
      )
    );
  }

  /**
   * The primitive a page or struct field is typed by: a field never read by its own
   * (`isUnreadPageField`, CG:pagination.go:312-327@08b721e2), the rest by purpose.
   *
   * @param property - a response field.
   * @returns the primitive, or `undefined` for the items, a holder or a field of no such type.
   */
  private toFieldPrimitive(property: IPaginationPropertyModel): PrimitiveKind | undefined {
    const { type } = property;
    return type.kind === TypeReferenceKind.primitive && isUnreadPageField(property)
      ? type.primitive
      : purposePrimitives.get(property.paginationPurpose ?? '');
  }

  /**
   * A page or struct field: the items are `[]T`, a holder is typed by its struct, the rest by
   * their primitive (`toFieldPrimitive`).
   *
   * @throws UnwritableSdkModelException for a field of no type the form check admits.
   */
  private toField(
    property: IPaginationPropertyModel,
    structs: readonly IGoPageStruct[],
    typeName: string,
    toName: (wireName: string) => string,
  ): IGoPageField {
    const primitive = this.toFieldPrimitive(property);
    const struct = structs.find(
      (candidate) => candidate.typeName === `${typeName}${toName(property.wireName)}`,
    );
    let goType = primitive === undefined ? undefined : goPrimitiveTypes.get(primitive);
    if (property.paginationPurpose === 'items') {
      goType = '[]T';
    } else if (struct !== undefined) {
      goType = `${struct.typeName}${struct.isGeneric ? '[T]' : ''}`;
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
      fieldName: toName(property.wireName),
      goType,
      isNullable: property.type.isNullable,
      isRequired: property.isRequired,
      isInline: property.isTopLevelArray,
    };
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
