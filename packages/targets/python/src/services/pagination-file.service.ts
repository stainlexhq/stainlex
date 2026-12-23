import type { ICasingModel, ISdkModel } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';

import { pythonImports } from '../constants/python-imports.constant.js';
import {
  hasPageBuild,
  pageModelTypeVar,
  renderPageBuild,
} from '../constants/python-page-build.constant.js';
import {
  indentPythonLines,
  toItemProtocolName,
} from '../constants/python-page-method.constant.js';
import { PythonTypeSide } from '../enums/python-type-side.enum.js';
import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonField } from '../interfaces/i-python-field.js';
import type { IPythonPageScheme } from '../interfaces/i-python-page-scheme.js';
import type { ITypesFileParts } from '../interfaces/i-types-file-parts.js';
import type { IPythonTypeScope } from '../interfaces/i-python-type-scope.js';
import type { PaginationSchemeService } from './pagination-scheme.service.js';

/** The module path of `pagination.py`, from the package root. */
const paginationModulePath: readonly string[] = ['pagination'];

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
 * - `next_page_info`, written by the scheme's `IPythonPageKindWriter`, one per kind, each citing its
 *   page; a `cursor_id` page's item `Protocol` is written here, before the classes
 *   (`L pagination.py:14-16@a345491`);
 * - a `build` classmethod after `next_page_info` when a field is read from a header, typed with a
 *   `_BaseModelT` declared before `_T` (`renderPageBuild`; `TP pagination.py:14,43-52@2ea32535`).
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
      blocks: [
        ...(schemes.some(hasPageBuild) ? [pageModelTypeVar] : []),
        typeVar,
        ...schemes.flatMap((scheme) => this.renderScheme(scheme, model.casing)),
      ],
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
        `class ${toItemProtocolName(scheme)}(Protocol):`,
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
    const nextPageInfo = scheme.kindWriter.renderNextPageInfo(scheme);
    const build = hasPageBuild(scheme) ? renderPageBuild(scheme) : { lines: [], imports: [] };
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
        ...indentPythonLines(nextPageInfo.lines),
        ...build.lines,
      ],
      imports: [
        pythonImports.list,
        pythonImports.generic,
        pythonImports.override,
        pythonImports.basePage,
        isAsync ? pythonImports.baseAsyncPage : pythonImports.baseSyncPage,
        ...fields.flatMap(({ imports }) => imports),
        ...nextPageInfo.imports,
        ...build.imports,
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
}
