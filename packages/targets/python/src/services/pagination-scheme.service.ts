import {
  type ICasingModel,
  type IPaginationPropertyModel,
  type IPaginationSchemeModel,
  type ISdkModel,
  PaginationKind,
  ParameterLocation,
} from '@stainlex/sdk-model';
import {
  type IUnwritableShape,
  type IUnwritableShapeRow,
  UnwritableSdkModelException,
} from '@stainlex/writer-kit';

import { pythonClientRefusalRows as rows } from '../constants/python-client-refusal-rows.constant.js';
import { findHeaderCoercion } from '../constants/python-page-build.constant.js';
import {
  findPagePropertyProblem,
  listChildFields,
  toPageClassField,
} from '../constants/python-page-field.constant.js';
import { pythonImports } from '../constants/python-imports.constant.js';
import { toItemProtocolName } from '../constants/python-page-method.constant.js';
import { pythonTarget } from '../constants/python-target.constant.js';
import { toNotYetWrittenShape } from '../constants/unwritable-shape-rules.constant.js';
import type { IPageCursorPurposes } from '../interfaces/i-page-cursor-purposes.js';
import type { IPythonPageKindWriter } from '../interfaces/i-python-page-kind-writer.js';
import type { IPythonPageCursor } from '../interfaces/i-python-page-cursor.js';
import type { IPythonPageField } from '../interfaces/i-python-page-field.js';
import type { IPythonPageHeaderField } from '../interfaces/i-python-page-header-field.js';
import type { IPythonPageHolder } from '../interfaces/i-python-page-holder.js';
import type { IPythonPageScheme } from '../interfaces/i-python-page-scheme.js';
import type { IShapeSubject } from '../interfaces/i-shape-subject.js';
import type { PythonNamingService } from './python-naming.service.js';

/** Every name `pagination.py` may import (`Field as FieldInfo` binds `FieldInfo`). */
const importedNames: ReadonlySet<string> = new Set(
  Object.values(pythonImports).map(({ name }) => name.split(' as ').at(-1) ?? name),
);

/**
 * Checks a pagination scheme against the observed Python pages and reads it into what the page
 * classes are written from.
 *
 * @remarks
 * Six kinds have an observed page, so they are the only ones written, each by its
 * `IPythonPageKindWriter`, which also lists the purposes a scheme of its kind may give its fields; a
 * response field with any other purpose, or none, has no observed field, so the scheme is refused.
 * `max_per_page` is documentation only (F13): a request parameter of the method, or a plain response
 * field (PG-6, UNCONFIRMED, U-26; TP's `per_page`, `TP pagination.py:21@2ea32535`). Every other shape
 * is refused (`Unsupported/NotYetWritten`) rather than written to the F13 contract, which would
 * invent an output shape (P1):
 * - `cursor`: a response field holds the next cursor, sent as a request parameter, with a second pair
 *   for the previous one (`A pagination.py:13-47,108-113@40155da`, the id and token pages);
 * - `cursor_id`: the last or first item's own field is the cursor
 *   (`L pagination.py:18-55@a345491`); a scheme with no previous parameter is that page's forward
 *   half only, which no SDK shows alone (UNCONFIRMED);
 * - `fake_page`: a page with no next page (`L pagination.py:98-120@a345491`);
 * - `page_number`: the page after the current page field, up to the total page count field when
 *   present (`H pagination.py:13-37@9be4f05`; `LP src/llama_cloud/pagination.py:212-234@a1c45653`),
 *   or, with no current page field, the request's page plus one, stopping on an empty page
 *   (`GP src/gcore/pagination.py:315-329@a64efa11`), with the total stop when there is a total
 *   (composed, UNCONFIRMED, PG-7, U-22; task 1384);
 * - `offset`: the request's offset plus the items received, sent as the offset parameter while it
 *   is below the total count field (`GP pagination.py:91-116@a64efa11`, gcore-python, task 1326),
 *   with no total until an empty page (`GP :435-463`), or from `offset_count_start_field`
 *   (`LP src/llama_cloud/pagination.py:26-55@a1c45653`; task 1385). One sent in the body has no
 *   observed page;
 * - `cursor_url`: a field holds the next page's URL, requested as given
 *   (`SP src/spotted/pagination.py:15-52@b51a3cc6`, task 1383); read from the `Link` header, its
 *   `rel="next"` target, set by the page's `build` (UNCONFIRMED, PG-1, U-21).
 *
 * A response field with no purpose (H's `total` and `size`, declared with none at
 * `openapi.stainless.yml:136-165@d0fe5dad`) is a plain optional field of the page, `Optional[T] = None`
 * in config order (`H pagination.py:13-17@9be4f05`; task 1321). A request field with no purpose
 * (A's `limit`) is a plain parameter of each paginated method: no
 * page reads or sends it (`A pagination.py:13-47@40155da`, whose pages send only `after_id` and
 * `before_id`, beside the `limit` argument of `A resources/models.py:89-94@40155da`; M7 parity round 1).
 *
 * Refused for lack of an observed page: an `offset` scheme sent in the body; a `page_number` scheme
 * with no current page field sent in the body; a request field nested in another; a field read from
 * a header as a type other than a string, an integer or a boolean, into a holder, or from `Link`
 * other than a `cursor_url_field`; and a field with a purpose no observed page has. A response field
 * nested in a holder is read through it (task 1387). A response that is itself the item array, and a
 * field read from a header, are set by the page's `build` (`TP pagination.py:43-52@2ea32535`,
 * `GP pagination.py:400-406@a64efa11`; task 1386). `continue_on_empty_items` overrides
 * `has_next_page` (task 1388); a scheme `description` is accepted and written nowhere, as no pinned
 * page class has a docstring (PG-5, UNCONFIRMED, U-27); a previous cursor sent in the body is sent
 * and read back as the next one is (UNCONFIRMED, PG-4, U-25).
 */
export class PaginationSchemeService {
  /**
   * @param pythonNamingService - names the page class and its fields.
   * @param pageKindWriters - the writer of each kind that has an observed page, by its kind.
   */
  constructor(
    private readonly pythonNamingService: PythonNamingService,
    private readonly pageKindWriters: ReadonlyMap<PaginationKind, IPythonPageKindWriter>,
  ) {}

  /**
   * Reads one scheme.
   *
   * @param scheme - the SDK model's scheme.
   * @param model - the SDK model: its casing, which names the page class, and its schemes, whose
   *   classes no holder model may share a name with.
   * @returns the scheme as a page is written from it.
   * @throws UnwritableSdkModelException for a scheme no observed page covers, or with a holder model
   *   named as another name `pagination.py` binds.
   */
  resolveScheme(scheme: IPaginationSchemeModel, model: ISdkModel): IPythonPageScheme {
    const kindWriter = this.requireKindWriter(scheme);
    const { purposes } = kindWriter;
    const items = this.findProperty(scheme.responseProperties, 'items');
    if (items === undefined) {
      throw this.toRefusal(scheme, rows.paginationItemsField);
    }
    const next = this.toCursor(scheme, purposes.next, true);
    const previous = this.toCursor(scheme, purposes.previous, false);
    this.assertRequestReadInQuery(scheme);
    const className = this.pythonNamingService.toTypeName(scheme.name, model.casing);
    const holders = this.listHolders(scheme, className, items, model.casing);
    this.assertHolderNamesFree(scheme, model, holders);
    const itemCursor = this.findProperty(scheme.responseProperties, 'cursor_item_id');
    return {
      className,
      kindWriter,
      itemsName: this.pythonNamingService.toMemberName(items.wireName),
      itemsWireName: items.wireName,
      items: this.toPageField(items),
      fields: listChildFields(scheme, []).map((property) => toPageClassField(property)),
      holders,
      hasNextPage: this.findPageField(scheme, 'has_next_page'),
      pageParamName: this.findPageParamName(scheme),
      currentPageField: this.findPageField(scheme, 'current_page_number_field'),
      totalPageCountField: this.findPageField(scheme, 'total_page_count_field'),
      offsetTotalCountField: this.findPageField(scheme, 'offset_total_count_field'),
      offsetStartField: this.findPageField(scheme, 'offset_count_start_field'),
      cursorUrlField: this.findPageField(scheme, 'cursor_url_field'),
      itemsFromWholeBody: items.isTopLevelArray,
      continuesOnEmptyItems: scheme.continuesOnEmptyItems,
      headerFields: this.listHeaderFields(scheme),
      next,
      previous,
      itemCursorField: itemCursor === undefined ? null : toPageClassField(itemCursor),
      paramLocation: scheme.paramLocation,
    };
  }

  /**
   * The response fields that hold other page fields, each as its model, named `<Page><Holder>`
   * (`CP src/cloudflare/pagination.py:41-50,189-194@528eb8e8`; `GP src/gcore/pagination.py:497@a64efa11`),
   * in config order: the SDK model lists each nested field after its parent. A holder's fields are
   * each optional, as every one CP and GP write is.
   */
  private listHolders(
    scheme: IPaginationSchemeModel,
    className: string,
    items: IPaginationPropertyModel,
    casing: ICasingModel,
  ): IPythonPageHolder[] {
    return this.listHolderProperties(scheme).map((property) => ({
      className: this.toHolderClassName(className, property, casing),
      memberPath: this.toMemberPath(property),
      holdsItems: property.path.every((wireName, index) => items.path[index] === wireName),
      fields: listChildFields(scheme, property.path).map((child) => ({
        ...toPageClassField(child),
        isRequired: false,
      })),
    }));
  }

  /** The response fields that hold other page fields, in config order. */
  private listHolderProperties(scheme: IPaginationSchemeModel): IPaginationPropertyModel[] {
    return scheme.responseProperties.filter(
      (property) => !property.isItemField && listChildFields(scheme, property.path).length > 0,
    );
  }

  /** A holder's model name, `<Page><Holder>`. */
  private toHolderClassName(
    className: string,
    { wireName }: IPaginationPropertyModel,
    casing: ICasingModel,
  ): string {
    return `${className}${this.pythonNamingService.toTypeName(wireName, casing)}`;
  }

  /**
   * Refuses the schemes and fields no observed page covers.
   *
   * @returns the writer of the scheme's kind.
   */
  private requireKindWriter(scheme: IPaginationSchemeModel): IPythonPageKindWriter {
    const kindWriter = this.pageKindWriters.get(scheme.kind);
    if (kindWriter === undefined) {
      throw this.toRefusal(
        scheme,
        rows.paginationKind,
        `the ${scheme.kind} kind, which no observed page covers`,
      );
    }
    const { purposes } = kindWriter;
    this.assertProperties(scheme, scheme.responseProperties, purposes.response, 'response');
    // A request field of no purpose is a plain parameter of the method, never read by the page.
    const purposedRequest = scheme.requestProperties.filter(
      ({ paginationPurpose }) => paginationPurpose !== null,
    );
    this.assertProperties(scheme, purposedRequest, purposes.request, 'request');
    return kindWriter;
  }

  /**
   * Refuses a property no page reads: a request field nested in another, a response field read from
   * a header as no page does or into a holder, or a field of another purpose.
   */
  private assertProperties(
    scheme: IPaginationSchemeModel,
    properties: readonly IPaginationPropertyModel[],
    allowedPurposes: readonly string[],
    side: string,
  ): void {
    for (const property of properties) {
      const subject = `${side} field ${property.wireName}`;
      const problem = findPagePropertyProblem(property, allowedPurposes, side === 'request');
      if (problem !== null) {
        throw this.toRefusal(scheme, rows.paginationField, `${subject} ${problem}`);
      }
    }
  }

  /**
   * Reads a cursor from its request parameter and the field it is read from.
   *
   * @param purposes - the parameter's purpose and the field's; `null` for a kind with no cursor.
   * @param isRequired - whether the scheme must have it: the next cursor, not the previous one.
   * @returns the cursor, or `null` when the kind or the scheme has none.
   */
  private toCursor(
    scheme: IPaginationSchemeModel,
    purposes: IPageCursorPurposes | null,
    isRequired: boolean,
  ): IPythonPageCursor | null {
    if (purposes === null) {
      return null;
    }
    const param = this.findProperty(scheme.requestProperties, purposes.param);
    const field = this.findProperty(scheme.responseProperties, purposes.field);
    if (param === undefined || field === undefined) {
      if (isRequired || param !== undefined) {
        throw this.toRefusal(
          scheme,
          rows.paginationCursor,
          `a cursor without its ${purposes.param} or ${purposes.field}`,
        );
      }
      return null;
    }
    return { paramName: param.wireName, ...this.toPageField(field) };
  }

  /**
   * Refuses a page that reads its offset or page number from the request's query while sending it
   * in the body: an `offset` page, and a `page_number` page with no current page field. No page
   * shows either sent in the body.
   */
  private assertRequestReadInQuery(scheme: IPaginationSchemeModel): void {
    if (scheme.paramLocation !== ParameterLocation.body) {
      return;
    }
    if (scheme.kind === PaginationKind.offset) {
      throw this.toRefusal(scheme, rows.paginationOffsetInBody);
    }
    const readsRequestPage =
      scheme.kind === PaginationKind.pageNumber &&
      this.findProperty(scheme.responseProperties, 'current_page_number_field') === undefined;
    if (readsRequestPage) {
      throw this.toRefusal(scheme, rows.paginationPageInBody);
    }
  }

  /** The page or offset parameter's wire name; a kind's purposes admit at most one of the two. */
  private findPageParamName({ requestProperties }: IPaginationSchemeModel): string | null {
    const param =
      this.findProperty(requestProperties, 'page_number_param') ??
      this.findProperty(requestProperties, 'offset_count_param');
    return param?.wireName ?? null;
  }

  /**
   * The response fields read from a header, as the page's `build` sets them, in config order; a
   * field of a type no page coerces is already refused.
   */
  private listHeaderFields(scheme: IPaginationSchemeModel): IPythonPageHeaderField[] {
    return scheme.responseProperties.flatMap(({ fromHeader, wireName, type }) =>
      fromHeader === null
        ? []
        : [
            {
              wireName,
              headerName: fromHeader,
              coercion: findHeaderCoercion(type) ?? null,
            },
          ],
    );
  }

  /** The response field with a purpose as a page field, or `null` when the scheme has none. */
  private findPageField(scheme: IPaginationSchemeModel, purpose: string): IPythonPageField | null {
    const property = this.findProperty(scheme.responseProperties, purpose);
    return property === undefined ? null : this.toPageField(property);
  }

  /**
   * A field as `next_page_info` reads it: its member path from the page, or its own member alone for
   * an item's field; always present only when required, not nullable and on the page itself.
   */
  private toPageField(property: IPaginationPropertyModel): IPythonPageField {
    const memberPath = property.isItemField
      ? [this.pythonNamingService.toMemberName(property.wireName)]
      : this.toMemberPath(property);
    return {
      memberPath,
      isAlwaysPresent: memberPath.length === 1 && property.isRequired && !property.type.isNullable,
    };
  }

  /** The Python member names along a property's path. */
  private toMemberPath({ path }: IPaginationPropertyModel): string[] {
    return path.map((wireName) => this.pythonNamingService.toMemberName(wireName));
  }

  /** The property with a purpose, or `undefined`. */
  private findProperty(
    properties: readonly IPaginationPropertyModel[],
    purpose: string,
  ): IPaginationPropertyModel | undefined {
    return properties.find((property) => property.paginationPurpose === purpose);
  }

  /**
   * Refuses a holder model named as another name `pagination.py` binds, which it would shadow or be
   * shadowed by: a name the module may import (`PageInfo`, `BaseModel`, `GenericModel`), or a class
   * it declares for any scheme (another holder, an item `Protocol`, a page class). Every scheme's
   * classes count, a refused one's too, since they are named before the scheme is read.
   */
  private assertHolderNamesFree(
    scheme: IPaginationSchemeModel,
    { paginationSchemes, casing }: ISdkModel,
    holders: readonly IPythonPageHolder[],
  ): void {
    const declared = paginationSchemes.flatMap((each) => this.listDeclaredClassNames(each, casing));
    const clash = holders.find(
      ({ className }) =>
        importedNames.has(className) || declared.filter((name) => name === className).length > 1,
    );
    if (clash !== undefined) {
      throw this.toRefusal(
        scheme,
        rows.paginationHolderName,
        `the holder model ${clash.className} has a name pagination.py already binds`,
      );
    }
  }

  /** The classes `pagination.py` declares for a scheme: its holders, item `Protocol` and pages. */
  private listDeclaredClassNames(scheme: IPaginationSchemeModel, casing: ICasingModel): string[] {
    const className = this.pythonNamingService.toTypeName(scheme.name, casing);
    const hasItemProtocol =
      this.findProperty(scheme.responseProperties, 'cursor_item_id') !== undefined;
    return [
      ...this.listHolderProperties(scheme).map((property) =>
        this.toHolderClassName(className, property, casing),
      ),
      ...(hasItemProtocol ? [toItemProtocolName({ className })] : []),
      this.pythonNamingService.toSyncPageClassName(className),
      this.pythonNamingService.toAsyncPageClassName(className),
    ];
  }

  /**
   * Refuses each pagination scheme no observed page covers, at its config key, for
   * `PythonUnwritableShapeFinder` (moved here in task 1312). The reason is the one `resolveScheme`
   * throws, so what is refused is exactly what the writer would throw on.
   *
   * @param model - the SDK model: its schemes and casing.
   * @returns one shape per refused scheme, in config order.
   */
  findSchemeShapes(model: ISdkModel): IUnwritableShape[] {
    return model.paginationSchemes.flatMap((scheme, index) => {
      const refusal = this.findRefusal(scheme, model);
      if (refusal === null) {
        return [];
      }
      if (refusal.row === undefined) {
        throw refusal;
      }
      const subject: IShapeSubject = {
        description: `pagination scheme ${scheme.name}`,
        specPointer: null,
        configKeyPath: `pagination[${index}]`,
        name: scheme.name,
      };
      return [toNotYetWrittenShape(subject, { row: refusal.row, reason: refusal.reason })];
    });
  }

  /** The refusal `resolveScheme` throws for a scheme, or `null` when it is written. */
  private findRefusal(
    scheme: IPaginationSchemeModel,
    model: ISdkModel,
  ): UnwritableSdkModelException | null {
    try {
      this.resolveScheme(scheme, model);
      return null;
    } catch (error) {
      if (error instanceof UnwritableSdkModelException) {
        return error;
      }
      throw error;
    }
  }

  /**
   * The refusal of a scheme, through its refusal registry row.
   *
   * @param scheme - the scheme.
   * @param row - the row.
   * @param reason - the specific reason, when it names more than the row's.
   * @returns the exception to throw.
   */
  private toRefusal(
    scheme: IPaginationSchemeModel,
    row: IUnwritableShapeRow,
    reason: string = row.reason,
  ): UnwritableSdkModelException {
    return new UnwritableSdkModelException(
      pythonTarget,
      `pagination scheme ${scheme.name}`,
      reason,
      row,
    );
  }
}
