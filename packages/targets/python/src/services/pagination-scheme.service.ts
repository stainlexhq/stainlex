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
import { isLinkHeader } from '../constants/python-page-build.constant.js';
import { pythonTarget } from '../constants/python-target.constant.js';
import { toNotYetWrittenShape } from '../constants/unwritable-shape-rules.constant.js';
import type { IPageCursorPurposes } from '../interfaces/i-page-cursor-purposes.js';
import type { IPythonPageKindWriter } from '../interfaces/i-python-page-kind-writer.js';
import type { IPythonField } from '../interfaces/i-python-field.js';
import type { IPythonPageCursor } from '../interfaces/i-python-page-cursor.js';
import type { IPythonPageHeaderField } from '../interfaces/i-python-page-header-field.js';
import type { IPythonPageScheme } from '../interfaces/i-python-page-scheme.js';
import type { IShapeSubject } from '../interfaces/i-shape-subject.js';
import type { PythonNamingService } from './python-naming.service.js';

/**
 * Checks a pagination scheme against the observed Python pages and reads it into what the page
 * classes are written from.
 *
 * @remarks
 * Six kinds have an observed page, so they are the only ones written, each by its
 * `IPythonPageKindWriter`, which also lists the purposes a scheme of its kind may give its fields; a
 * response field with any other purpose, or none, has no observed field, so the scheme is refused.
 * `max_per_page` is documentation only (F13) and is accepted on the request alone. Every other shape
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
 *   (composed, UNCONFIRMED, PG-7; task 1384);
 * - `offset`: the request's offset plus the items received, sent as the offset parameter while it
 *   is below the total count field (`GP pagination.py:91-116@a64efa11`, gcore-python, `offset` and
 *   `count`; task 1326). A scheme without the total count field, with `offset_count_start_field`
 *   (GP reads the start from the request alone), or sent in the body has no observed page;
 * - `cursor_url`: a field holds the next page's URL, requested as given
 *   (`SP src/spotted/pagination.py:15-52@b51a3cc6`, task 1383); read from the `Link` header, its
 *   `rel="next"` target, set by the page's `build` (UNCONFIRMED, PG-1).
 *
 * A response field with no purpose (H's `total` and `size`, declared with none at
 * `openapi.stainless.yml:136-165@d0fe5dad`) is a plain optional field of the page, `Optional[T] = None`
 * in config order (`H pagination.py:13-17@9be4f05`; task 1321). A request field with no purpose
 * (A's `limit`) is a plain parameter of each paginated method: no
 * page reads or sends it (`A pagination.py:13-47@40155da`, whose pages send only `after_id` and
 * `before_id`, beside the `limit` argument of `A resources/models.py:89-94@40155da`; M7 parity round 1).
 *
 * Refused for lack of an observed page: an `offset` scheme sent in the body; a `page_number` scheme
 * with no current page field sent in the body;
 * `continue_on_empty_items`; a `description` (no page has one); a previous cursor sent in the body; a
 * field read from a header (but a `cursor_url` field read from `Link`) or nested; a response that is
 * itself the item array; and a field with a purpose no observed page has.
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
   * @param casing - the SDK model's casing, which names the page class.
   * @returns the scheme as a page is written from it.
   * @throws UnwritableSdkModelException for a scheme no observed page covers.
   */
  resolveScheme(scheme: IPaginationSchemeModel, casing: ICasingModel): IPythonPageScheme {
    const kindWriter = this.requireKindWriter(scheme);
    const { purposes } = kindWriter;
    const items = this.findProperty(scheme.responseProperties, 'items');
    if (items === undefined) {
      throw this.toRefusal(scheme, rows.paginationItemsField);
    }
    const next = this.toCursor(scheme, purposes.next, true);
    const previous = this.toCursor(scheme, purposes.previous, false);
    if (previous !== null && scheme.paramLocation === ParameterLocation.body) {
      throw this.toRefusal(scheme, rows.paginationPreviousCursorInBody);
    }
    this.assertRequestReadInQuery(scheme);
    const hasNextPage = this.findProperty(scheme.responseProperties, 'has_next_page');
    const itemCursor = this.findProperty(scheme.responseProperties, 'cursor_item_id');
    const pageFields = scheme.responseProperties.filter(({ isItemField }) => !isItemField);
    return {
      className: this.pythonNamingService.toTypeName(scheme.name, casing),
      kind: scheme.kind,
      kindWriter,
      itemsName: this.pythonNamingService.toMemberName(items.wireName),
      itemsPosition: pageFields.indexOf(items),
      fields: pageFields
        .filter(({ paginationPurpose }) => paginationPurpose !== 'items')
        .map((property) => this.toField(property)),
      hasNextPage: hasNextPage === undefined ? null : this.toField(hasNextPage),
      pageParamName: this.findProperty(scheme.requestProperties, 'page_number_param')?.wireName ?? null,
      currentPageField: this.findField(scheme, 'current_page_number_field'),
      totalPageCountField: this.findField(scheme, 'total_page_count_field'),
      offsetTotalCountField: this.findOffsetTotalCountField(scheme),
      cursorUrlField: this.findField(scheme, 'cursor_url_field'),
      headerFields: this.listHeaderFields(scheme),
      next,
      previous,
      itemCursorField: itemCursor === undefined ? null : this.toField(itemCursor),
      paramLocation: scheme.paramLocation,
    };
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
    if (scheme.continuesOnEmptyItems) {
      throw this.toRefusal(scheme, rows.paginationContinueOnEmpty);
    }
    if (scheme.description !== null) {
      throw this.toRefusal(scheme, rows.paginationDescription);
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

  /** Refuses a property read from a header, nested, the whole body, or of another purpose. */
  private assertProperties(
    scheme: IPaginationSchemeModel,
    properties: readonly IPaginationPropertyModel[],
    allowedPurposes: readonly string[],
    side: string,
  ): void {
    for (const property of properties) {
      const subject = `${side} field ${property.wireName}`;
      const problem = this.findPropertyProblem(property, allowedPurposes);
      if (problem !== null) {
        throw this.toRefusal(scheme, rows.paginationField, `${subject} ${problem}`);
      }
    }
  }

  /** Why no observed page has a property, or `null` when one does. */
  private findPropertyProblem(
    property: IPaginationPropertyModel,
    allowedPurposes: readonly string[],
  ): string | null {
    if (property.fromHeader !== null && !this.isLinkUrlField(property)) {
      return 'is read from a header';
    }
    if (property.isTopLevelArray) {
      return 'is the whole body';
    }
    if (!property.isItemField && property.path.length > 1) {
      return 'is nested in another field';
    }
    if (property.paginationPurpose === null) {
      return null;
    }
    return allowedPurposes.includes(property.paginationPurpose)
      ? null
      : `has the purpose ${property.paginationPurpose}`;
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
    return {
      paramName: param.wireName,
      memberName: this.pythonNamingService.toMemberName(field.wireName),
    };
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

  /**
   * The total count field an `offset` page stops at; `toCursor` has already refused a scheme
   * without one.
   *
   * @returns the field, or `null` for another kind.
   */
  private findOffsetTotalCountField(scheme: IPaginationSchemeModel): IPythonField | null {
    const field = this.findProperty(scheme.responseProperties, 'offset_total_count_field');
    return scheme.kind === PaginationKind.offset && field !== undefined
      ? this.toField(field)
      : null;
  }

  /**
   * Whether a property is a `cursor_url` page's next URL read from the `Link` header, the one header
   * field written (UNCONFIRMED, PG-1).
   */
  private isLinkUrlField({ fromHeader, paginationPurpose }: IPaginationPropertyModel): boolean {
    return (
      fromHeader !== null && isLinkHeader(fromHeader) && paginationPurpose === 'cursor_url_field'
    );
  }

  /** The response fields read from a header, as the page's `build` sets them, in config order. */
  private listHeaderFields(scheme: IPaginationSchemeModel): IPythonPageHeaderField[] {
    return scheme.responseProperties.flatMap(({ fromHeader, wireName }) =>
      fromHeader === null
        ? []
        : [{ memberName: this.pythonNamingService.toMemberName(wireName), headerName: fromHeader }],
    );
  }

  /** The response field with a purpose as a page field, or `null` when the scheme has none. */
  private findField(scheme: IPaginationSchemeModel, purpose: string): IPythonField | null {
    const property = this.findProperty(scheme.responseProperties, purpose);
    return property === undefined ? null : this.toField(property);
  }

  /** The property with a purpose, or `undefined`. */
  private findProperty(
    properties: readonly IPaginationPropertyModel[],
    purpose: string,
  ): IPaginationPropertyModel | undefined {
    return properties.find((property) => property.paginationPurpose === purpose);
  }

  /**
   * One response property as a field of the page, written as a model field is, with no docstring:
   * a page's fields have none (`A pagination.py:13-17@40155da`).
   */
  private toField(property: IPaginationPropertyModel): IPythonField {
    return {
      name: property.wireName,
      wireName: property.wireName,
      type: property.type,
      isRequired: property.isRequired,
      location: null,
      description: null,
    };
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
      try {
        this.resolveScheme(scheme, model.casing);
        return [];
      } catch (error) {
        if (error instanceof UnwritableSdkModelException && error.row !== undefined) {
          const subject: IShapeSubject = {
            description: `pagination scheme ${scheme.name}`,
            specPointer: null,
            configKeyPath: `pagination[${index}]`,
            name: scheme.name,
          };
          return [toNotYetWrittenShape(subject, { row: error.row, reason: error.reason })];
        }
        throw error;
      }
    });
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
