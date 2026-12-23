import {
  type ICasingModel,
  type ISdkModel,
  PaginationKind,
  ParameterLocation,
} from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';

import { renderOffsetPageBody } from '../constants/offset-page.constant.js';
import { pythonImports } from '../constants/python-imports.constant.js';
import { PythonTypeSide } from '../enums/python-type-side.enum.js';
import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonField } from '../interfaces/i-python-field.js';
import type { IPythonPageCursor } from '../interfaces/i-python-page-cursor.js';
import type { IPythonPageScheme } from '../interfaces/i-python-page-scheme.js';
import type { ITypesFileParts } from '../interfaces/i-types-file-parts.js';
import type { IPythonTypeScope } from '../interfaces/i-python-type-scope.js';
import type { PaginationSchemeService } from './pagination-scheme.service.js';

/** The module path of `pagination.py`, from the package root. */
const paginationModulePath: readonly string[] = ['pagination'];

/** Indents method lines one level; a blank line stays empty. */
function indent(lines: readonly string[]): string[] {
  return lines.map((line) => (line === '' ? '' : `    ${line}`));
}

/**
 * Writes `pagination.py`: a `Sync<Name>` and `Async<Name>` page class for each configured scheme,
 * named by the scheme's configured name.
 *
 * @remarks
 * The file is written only for an SDK with a scheme, and is generated output, so it takes the
 * writer's file header. Its docstrings and comments are written fresh (ruling ON-56) and it carries
 * no stainlex provenance (ruling ON-53); the evidence for each shape is here and in
 * `PaginationSchemeService`. The observed shapes are:
 * - a class extending `BaseSyncPage[_T]` (`BaseAsyncPage`), `BasePage[_T]` and `Generic[_T]`, with the
 *   items field `data: List[_T]` among the scheme's other fields in config order, the others written
 *   as a model's are (`A pagination.py:13-18,50-55@40155da`; `L pagination.py:18-21@a345491`;
 *   `H pagination.py:13-18@9be4f05`, where `total` precedes `items` as in its config); that the
 *   order follows the config is observed in H alone, as A's and L's configs are not pinned;
 * - `_get_page_items` returning the items, or `[]` when there are none
 *   (`A pagination.py:20-24@40155da`);
 * - a `has_next_page` override only when the scheme has that field: a field that may be missing is
 *   `False` only when it is present and false (`A pagination.py:26-31@40155da`), a required one is
 *   `has_more and super().has_next_page()` (`L pagination.py:29-32@a345491`); which of the two a
 *   `required` flag selects is UNCONFIRMED;
 * - `next_page_info` returning `PageInfo(params={<param>: <cursor>})`, `None` for an empty cursor
 *   (`A pagination.py:108-113@40155da`); with a previous cursor, it is read first when the request
 *   sent the previous parameter (`A pagination.py:35-47@40155da`); a `cursor_id` page reads the last
 *   (or first) item's field through a `Protocol` (`L pagination.py:14-16,38-55@a345491`); a
 *   `fake_page` returns `None` (`L pagination.py:114-120@a345491`); a `page_number` page requests
 *   the page after its current page field, read as 1 when missing, until its total page count
 *   field is reached (`H pagination.py:27-37@9be4f05`); an `offset` page requests the request's
 *   offset plus the items received while it is below the total count field
 *   (`GP pagination.py:91-116@a64efa11`);
 * - a scheme sent in the body passes `PageInfo(json=...)`, which the base client's `PageInfo` takes
 *   (`O _base_client.py:106-143@b90fe1f`); no page shows it (UNCONFIRMED).
 */
export class PaginationFileService {
  /**
   * @param paginationSchemeService - checks and reads each scheme.
   * @param parts - the layout, naming, annotation, class and module services: the class writes each
   *   page field as a model field and assembles the module as a `types/` module is.
   */
  constructor(
    private readonly paginationSchemeService: PaginationSchemeService,
    private readonly parts: ITypesFileParts,
  ) {}

  /**
   * Builds `pagination.py`.
   *
   * @param model - the SDK model.
   * @returns the file, unformatted and without its header; `null` when the SDK has no scheme.
   * @throws UnwritableSdkModelException for a scheme no observed page covers.
   */
  buildPaginationFile(model: ISdkModel): IOutputFile | null {
    if (model.paginationSchemes.length === 0) {
      return null;
    }
    const schemes = model.paginationSchemes.map((scheme) =>
      this.paginationSchemeService.resolveScheme(scheme, model.casing),
    );
    const typeVar: IPythonCodeBlock = {
      lines: ['_T = TypeVar("_T")'],
      imports: [pythonImports.typeVar],
    };
    const { content } = this.parts.typesModuleService.assembleModule({
      modulePath: paginationModulePath,
      exportedName: 'pagination',
      publicNames: schemes.flatMap(({ className }) => [`Sync${className}`, `Async${className}`]),
      blocks: [typeVar, ...schemes.flatMap((scheme) => this.renderScheme(scheme, model.casing))],
      hasFutureAnnotations: false,
    });
    return {
      path: this.parts.pythonLayoutService.toModuleFilePath(model, paginationModulePath),
      content,
    };
  }

  /** One scheme: the item `Protocol` a `cursor_id` page needs, then the sync and async classes. */
  private renderScheme(scheme: IPythonPageScheme, casing: ICasingModel): IPythonCodeBlock[] {
    const protocol =
      scheme.itemCursorField === null
        ? []
        : [this.renderItemProtocol(scheme, scheme.itemCursorField, casing)];
    return [
      ...protocol,
      this.renderPage(scheme, false, casing),
      this.renderPage(scheme, true, casing),
    ];
  }

  /** The `Protocol` naming the field a `cursor_id` page reads from its items. */
  private renderItemProtocol(
    scheme: IPythonPageScheme,
    itemCursorField: IPythonField,
    casing: ICasingModel,
  ): IPythonCodeBlock {
    const annotation = this.parts.pythonAnnotationService.toAnnotation(
      itemCursorField.type,
      this.toScope(scheme, casing),
    );
    const optional = itemCursorField.type.isNullable
      ? annotation
      : {
          text: `Optional[${annotation.text}]`,
          imports: [pythonImports.optional, ...annotation.imports],
        };
    return {
      lines: [
        '@runtime_checkable',
        `class ${this.toProtocolName(scheme)}(Protocol):`,
        `    ${this.parts.pythonNamingService.toMemberName(itemCursorField.wireName)}: ${optional.text}`,
      ],
      imports: [pythonImports.protocol, pythonImports.runtimeCheckable, ...optional.imports],
    };
  }

  /** One page class, sync or async. */
  private renderPage(
    scheme: IPythonPageScheme,
    isAsync: boolean,
    casing: ICasingModel,
  ): IPythonCodeBlock {
    const scope = this.toScope(scheme, casing);
    const fields = scheme.fields.map((field) =>
      this.parts.pythonClassService.renderField(field, scope),
    );
    const { itemsName } = scheme;
    const base = isAsync ? 'BaseAsyncPage' : 'BaseSyncPage';
    const nextPageInfo = this.renderNextPageInfo(scheme);
    const fieldLines = fields.map(({ text }) => `    ${text}`);
    fieldLines.splice(scheme.itemsPosition, 0, `    ${itemsName}: List[_T]`);
    return {
      lines: [
        `class ${isAsync ? 'Async' : 'Sync'}${scheme.className}(${base}[_T], BasePage[_T], Generic[_T]):`,
        ...fieldLines,
        '',
        '    @override',
        '    def _get_page_items(self) -> List[_T]:',
        `        ${itemsName} = self.${itemsName}`,
        `        if not ${itemsName}:`,
        '            return []',
        `        return ${itemsName}`,
        ...this.renderHasNextPage(scheme),
        '',
        '    @override',
        ...indent(nextPageInfo.lines),
      ],
      imports: [
        pythonImports.list,
        pythonImports.generic,
        pythonImports.override,
        pythonImports.basePage,
        isAsync ? pythonImports.baseAsyncPage : pythonImports.baseSyncPage,
        ...fields.flatMap(({ imports }) => imports),
        ...nextPageInfo.imports,
      ],
    };
  }

  /** The `has_next_page` override of a scheme with that field, as lines of a class body. */
  private renderHasNextPage({ hasNextPage }: IPythonPageScheme): string[] {
    if (hasNextPage === null) {
      return [];
    }
    const name = this.parts.pythonNamingService.toMemberName(hasNextPage.wireName);
    const isRequired = hasNextPage.isRequired && !hasNextPage.type.isNullable;
    return [
      '',
      '    @override',
      '    def has_next_page(self) -> bool:',
      `        ${name} = self.${name}`,
      ...(isRequired
        ? [`        return ${name} and super().has_next_page()`]
        : [
            `        if ${name} is not None and ${name} is False:`,
            '            return False',
            '',
            '        return super().has_next_page()',
          ]),
    ];
  }

  /** `next_page_info` as the lines of a method, and the imports it needs. */
  private renderNextPageInfo(scheme: IPythonPageScheme): IPythonCodeBlock {
    const { kind, next, previous } = scheme;
    if (kind === PaginationKind.fakePage || next === null) {
      return {
        lines: [
          'def next_page_info(self) -> None:',
          '    """A list that is not paginated, so no page follows this one."""',
          '    return None',
        ],
        imports: [],
      };
    }
    const isItemCursor = kind === PaginationKind.cursorId;
    const body = isItemCursor
      ? this.renderItemCursorBody(scheme, next, previous)
      : this.renderFieldBody(scheme, next, previous);
    return {
      lines: ['def next_page_info(self) -> Optional[PageInfo]:', ...indent(body)],
      imports: [
        pythonImports.optional,
        pythonImports.pageInfo,
        ...(isItemCursor ? [pythonImports.any, pythonImports.cast] : []),
      ],
    };
  }

  /** The body for a cursor or page number held in a field of the page. */
  private renderFieldBody(
    scheme: IPythonPageScheme,
    next: IPythonPageCursor,
    previous: IPythonPageCursor | null,
  ): string[] {
    const { totalPageCountField } = scheme;
    const offsetTotalField = scheme.offsetTotalCountField;
    if (offsetTotalField !== null) {
      return renderOffsetPageBody(next, offsetTotalField);
    }
    return totalPageCountField === null
      ? this.renderFieldCursorBody(scheme, next, previous)
      : this.renderPageNumberBody(scheme, next, totalPageCountField);
  }

  /**
   * The body for a page number: the page after the current one, which is 1 when the field is
   * missing, until the total page count is reached (`H pagination.py:27-37@9be4f05`).
   */
  private renderPageNumberBody(
    scheme: IPythonPageScheme,
    current: IPythonPageCursor,
    totalPageCountField: IPythonField,
  ): string[] {
    const totalName = this.parts.pythonNamingService.toMemberName(totalPageCountField.wireName);
    return [
      `current_page = self.${current.memberName}`,
      'if current_page is None:',
      '    current_page = 1',
      '',
      `total_pages = self.${totalName}`,
      'if total_pages is not None and current_page >= total_pages:',
      '    return None',
      '',
      `return ${this.toPageInfo(scheme, current, 'current_page + 1')}`,
    ];
  }

  /** The body for a cursor held in a field of the page, with a previous one when configured. */
  private renderFieldCursorBody(
    scheme: IPythonPageScheme,
    next: IPythonPageCursor,
    previous: IPythonPageCursor | null,
  ): string[] {
    const toPage = (cursor: IPythonPageCursor): string[] => [
      `${cursor.memberName} = self.${cursor.memberName}`,
      `if not ${cursor.memberName}:`,
      '    return None',
      '',
      `return ${this.toPageInfo(scheme, cursor, cursor.memberName)}`,
    ];
    if (previous === null) {
      return toPage(next);
    }
    return [
      `if self._options.params.get(${JSON.stringify(previous.paramName)}):`,
      ...indent(toPage(previous)),
      '',
      ...toPage(next),
    ];
  }

  /** The body for a cursor held in the last (or first) item, with the first when configured. */
  private renderItemCursorBody(
    scheme: IPythonPageScheme,
    next: IPythonPageCursor,
    previous: IPythonPageCursor | null,
  ): string[] {
    const { itemsName } = scheme;
    const protocol = this.toProtocolName(scheme);
    const toPage = (cursor: IPythonPageCursor, index: string): string[] => [
      `item = cast(Any, ${itemsName}[${index}])`,
      `if not isinstance(item, ${protocol}) or item.${cursor.memberName} is None:`,
      '    return None',
      '',
      `return ${this.toPageInfo(scheme, cursor, `item.${cursor.memberName}`)}`,
    ];
    const empty = [
      `${itemsName} = self.${itemsName}`,
      `if not ${itemsName}:`,
      '    return None',
      '',
    ];
    if (previous === null) {
      return [...empty, ...toPage(next, '-1')];
    }
    return [
      `is_forwards = not self._options.params.get(${JSON.stringify(previous.paramName)}, False)`,
      '',
      ...empty,
      'if is_forwards:',
      ...indent(toPage(next, '-1')),
      'else:',
      ...indent(toPage(previous, '0')),
    ];
  }

  /** The name of a `cursor_id` page's item `Protocol`. */
  private toProtocolName({ className }: IPythonPageScheme): string {
    return `${className}Item`;
  }

  /** The scope a page's types are written in. */
  private toScope(scheme: IPythonPageScheme, casing: ICasingModel): IPythonTypeScope {
    return {
      side: PythonTypeSide.model,
      modelsByName: new Map(),
      casing,
      subject: `pagination scheme ${scheme.className}`,
      nestedClassModule: null,
      sortsRequestFields: true,
    };
  }

  /** The `PageInfo` that requests a page with a cursor: in the query, or in the JSON body. */
  private toPageInfo(scheme: IPythonPageScheme, cursor: IPythonPageCursor, value: string): string {
    const argument = scheme.paramLocation === ParameterLocation.body ? 'json' : 'params';
    return `PageInfo(${argument}={${JSON.stringify(cursor.paramName)}: ${value}})`;
  }
}
