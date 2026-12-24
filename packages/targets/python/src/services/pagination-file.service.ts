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
  toPageFieldRead,
  toPageFieldVariable,
} from '../constants/python-page-method.constant.js';
import { PythonTypeSide } from '../enums/python-type-side.enum.js';
import type { IPythonAnnotation } from '../interfaces/i-python-annotation.js';
import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonField } from '../interfaces/i-python-field.js';
import type { IPythonPageField } from '../interfaces/i-python-page-field.js';
import type { IPythonPageHolder } from '../interfaces/i-python-page-holder.js';
import type { IPythonPageScheme } from '../interfaces/i-python-page-scheme.js';
import type { ITypesFileParts } from '../interfaces/i-types-file-parts.js';
import type { IPythonTypeScope } from '../interfaces/i-python-type-scope.js';
import type { PaginationSchemeService } from './pagination-scheme.service.js';

/** The module path of `pagination.py`, from the package root. */
const paginationModulePath: readonly string[] = ['pagination'];

/**
 * Whether two member paths name the same field.
 *
 * @param left - one path.
 * @param right - the other.
 * @returns whether they are equal.
 */
function isSamePath(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((member, index) => right[index] === member);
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
      this.paginationSchemeService.resolveScheme(scheme, model),
    );
    const typeVar: IPythonCodeBlock = {
      lines: ['_T = TypeVar("_T")'],
      imports: [pythonImports.typeVar],
    };
    const { content } = this.parts.typesModuleService.assembleModule({
      modulePath: paginationModulePath,
      exportedName: 'pagination',
      publicNames: schemes.flatMap(({ className, holders }) => [
        ...holders.map((holder) => holder.className),
        this.parts.pythonNamingService.toSyncPageClassName(className),
        this.parts.pythonNamingService.toAsyncPageClassName(className),
      ]),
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

  /**
   * One scheme: the item `Protocol` a `cursor_id` page needs, the holder models, then the sync and
   * async classes.
   */
  private renderScheme(scheme: IPythonPageScheme, casing: ICasingModel): IPythonCodeBlock[] {
    const protocol =
      scheme.itemCursorField === null
        ? []
        : [this.renderItemProtocol(scheme, scheme.itemCursorField, casing)];
    return [
      ...protocol,
      ...this.renderHolders(scheme, [], this.toScope(scheme, casing)),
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

  /**
   * The holder models directly under a path, each after the holders inside it, so a model is declared
   * before the field that names it (`CP src/cloudflare/pagination.py:189-194@528eb8e8`).
   */
  private renderHolders(
    scheme: IPythonPageScheme,
    parentPath: readonly string[],
    scope: IPythonTypeScope,
  ): IPythonCodeBlock[] {
    return scheme.holders
      .filter(({ memberPath }) => isSamePath(memberPath.slice(0, -1), parentPath))
      .flatMap((holder) => [
        ...this.renderHolders(scheme, holder.memberPath, scope),
        this.renderHolder(scheme, holder, scope),
      ]);
  }

  /**
   * One holder model: generic in the item when the items sit in it, its fields optional with a blank
   * line between them (`CP src/cloudflare/pagination.py:41-48@528eb8e8`).
   */
  private renderHolder(
    scheme: IPythonPageScheme,
    holder: IPythonPageHolder,
    scope: IPythonTypeScope,
  ): IPythonCodeBlock {
    const members = this.renderMembers(scheme, holder.memberPath, holder.fields, scope);
    const base = holder.holdsItems ? 'GenericModel, Generic[_T]' : 'BaseModel';
    return {
      lines: [
        `class ${holder.className}(${base}):`,
        ...members.lines.flatMap((line, index) =>
          index === 0 ? [`    ${line}`] : ['', `    ${line}`],
        ),
      ],
      imports: [
        holder.holdsItems ? pythonImports.genericModel : pythonImports.baseModel,
        ...(holder.holdsItems ? [pythonImports.generic] : []),
        ...members.imports,
      ],
    };
  }

  /**
   * The fields of the page or of a holder, unindented: the items `List[_T]` on the page and
   * `Optional[List[_T]] = None` in a holder (`CP :42`), a holder `Optional[<Holder>] = None`
   * (`CP :52-53`), and any other field as a model's. The items and holder lines take a model field's
   * name and alias (`PythonClassService.renderModelMember`); an alias there is UNCONFIRMED, U-48, as no
   * pinned page aliases a field (by analogy with a model field,
   * `O types/vehicles_for_agency_list_response.py:51@b90fe1f`).
   */
  private renderMembers(
    scheme: IPythonPageScheme,
    parentPath: readonly string[],
    fields: readonly IPythonField[],
    scope: IPythonTypeScope,
  ): IPythonCodeBlock {
    const isInHolder = parentPath.length > 0;
    const { pythonClassService } = this.parts;
    const rendered = fields.map((field): IPythonCodeBlock => {
      const memberPath = [...parentPath, this.parts.pythonNamingService.toMemberName(field.name)];
      const holder = scheme.holders.find((candidate) =>
        isSamePath(candidate.memberPath, memberPath),
      );
      let line: IPythonAnnotation;
      if (isSamePath(memberPath, scheme.items.memberPath)) {
        const items = isInHolder
          ? { text: 'Optional[List[_T]]', imports: [pythonImports.list, pythonImports.optional] }
          : { text: 'List[_T]', imports: [pythonImports.list] };
        line = pythonClassService.renderModelMember(field, items, isInHolder, scope);
      } else if (holder === undefined) {
        line = pythonClassService.renderField(field, scope);
      } else {
        const type = holder.holdsItems ? `${holder.className}[_T]` : holder.className;
        const optional = { text: `Optional[${type}]`, imports: [pythonImports.optional] };
        line = pythonClassService.renderModelMember(field, optional, true, scope);
      }
      return { lines: [line.text], imports: line.imports };
    });
    return {
      lines: rendered.flatMap(({ lines }) => lines),
      imports: rendered.flatMap(({ imports }) => imports),
    };
  }

  /** One page class, sync or async. */
  private renderPage(
    scheme: IPythonPageScheme,
    isAsync: boolean,
    casing: ICasingModel,
  ): IPythonCodeBlock {
    const members = this.renderMembers(scheme, [], scheme.fields, this.toScope(scheme, casing));
    const { itemsName } = scheme;
    const base = isAsync ? 'BaseAsyncPage' : 'BaseSyncPage';
    const { pythonNamingService } = this.parts;
    const pageClassName = isAsync
      ? pythonNamingService.toAsyncPageClassName(scheme.className)
      : pythonNamingService.toSyncPageClassName(scheme.className);
    const nextPageInfo = scheme.kindWriter.renderNextPageInfo(scheme);
    const build = hasPageBuild(scheme) ? renderPageBuild(scheme) : { lines: [], imports: [] };
    return {
      lines: [
        `class ${pageClassName}(${base}[_T], BasePage[_T], Generic[_T]):`,
        ...members.lines.map((line) => `    ${line}`),
        '',
        '    @override',
        '    def _get_page_items(self) -> List[_T]:',
        ...indentPythonLines(indentPythonLines(toPageFieldRead(itemsName, scheme.items))),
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
        ...members.imports,
        ...nextPageInfo.imports,
        ...build.imports,
      ],
    };
  }

  /**
   * The `has_next_page` override, as lines of a class body: from `next_page_info` alone for a scheme
   * that continues past empty pages (`TP src/modern_treasury/pagination.py:31-33@2ea32535`;
   * `MP src/metronome/pagination.py:87-89@baf83a03`; the form is seen, the key behind it
   * UNCONFIRMED, PG-3, U-24), else from the scheme's `has_next_page` field when it has one. With
   * both, a `has_next_page` field that is `False` stops first, then `next_page_info` decides, as the
   * TypeScript page does (`typescript/src/services/page-navigation.service.ts:36,56-60`; composed,
   * UNCONFIRMED, U-49: no pin has both, ruling R39).
   */
  private renderHasNextPage({ hasNextPage, continuesOnEmptyItems }: IPythonPageScheme): string[] {
    let body: string[];
    if (hasNextPage !== null) {
      body = this.renderHasNextPageFromField(hasNextPage, continuesOnEmptyItems);
    } else if (continuesOnEmptyItems) {
      body = ['return self.next_page_info() is not None'];
    } else {
      return [];
    }
    return [
      '',
      '    @override',
      '    def has_next_page(self) -> bool:',
      ...indentPythonLines(indentPythonLines(body)),
    ];
  }

  /**
   * The `has_next_page` body, unindented, of a scheme with a `has_next_page` field: `False` stops
   * first when the scheme continues past empty pages, then `next_page_info` decides; otherwise the
   * field's own forms (`A pagination.py:26-31@40155da`, `L pagination.py:29-32@a345491`).
   */
  private renderHasNextPageFromField(
    hasNextPage: IPythonPageField,
    continuesOnEmptyItems: boolean,
  ): string[] {
    const name = toPageFieldVariable(hasNextPage);
    let decision: string[];
    if (continuesOnEmptyItems) {
      decision = [
        `if ${name} is False:`,
        '    return False',
        '',
        'return self.next_page_info() is not None',
      ];
    } else if (hasNextPage.isAlwaysPresent) {
      decision = [`return ${name} and super().has_next_page()`];
    } else {
      decision = [
        `if ${name} is not None and ${name} is False:`,
        '    return False',
        '',
        'return super().has_next_page()',
      ];
    }
    return [...toPageFieldRead(name, hasNextPage), ...decision];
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
