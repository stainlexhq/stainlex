import { type IOutputFile, UnwritableSdkModelException } from '@stainlex/writer-kit';

import { toOffsetNextPageLines } from '../constants/go-offset-page.constant.js';
import {
  goPaginationFilePath,
  goPaginationPackageName,
} from '../constants/go-pagination.constant.js';
import {
  listWrittenMethods,
  listWrittenResources,
} from '../constants/go-written-scope.constant.js';
import { toGoStringLiteral, toGoStructTag } from '../constants/go-string-literal.constant.js';
import { goTarget } from '../constants/go-target.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoPageCursor, IGoPageField, IGoPageScheme } from '../interfaces/i-go-page-scheme.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { GoSourceService } from './go-source.service.js';
import type { PaginationSchemeService } from './pagination-scheme.service.js';

/** The doc comment every `GetNextPage` carries (A:pagination.go:45-47@80df704). */
const getNextPageDoc = [
  '// GetNextPage returns the next page as defined by this pagination style. When',
  "// there is no next page, this function will return a 'nil' for the page value, but",
  '// will not return an error',
];

/**
 * Writes `packages/pagination/pagination.go`: for each written scheme its page type, with
 * `GetNextPage` and `SetPageConfig`, and its auto-pager, in the v2 shape of A (anthropic-sdk-go
 * v1.31.0, `80df704`).
 *
 * @remarks
 * - **Page** (A:pagination.go:21-93@80df704): `Data []T`, then the response fields in config order
 *   tagged `json:"x"` and `api:"nullable"` when nullable (never `api:"required"`: A's `has_more` has
 *   none, A:23), the `JSON` metadata struct of one `respjson.Field` per field then `ExtraFields` and
 *   `raw`, and the private `cfg` and `res`.
 * - **An offset page** (GG:packages/pagination/pagination.go:124-186@b5bb6af9, task 1336) has no
 *   `has_next_page` check; its `GetNextPage` sends the request's offset plus the items received
 *   while that is below the total (`toOffsetNextPageLines`).
 * - **`GetNextPage`** stops on an empty page, then when `has_next_page` is present and false
 *   (A:49-55), then on an empty cursor. A forward-only scheme reads the next cursor and sends it as
 *   its query parameter, testing `len(next) == 0` (A:165-181, 271-287); a scheme with a previous
 *   cursor too sends the previous one when the request already carries its parameter, else the next
 *   one, testing `next == ""` (A:56-75). Both end in the same request (A:76-84).
 * - **Auto-pager** (A:95-138@80df704): `page`, `cur`, `idx`, `run`, `err` and the embedded
 *   `paramObj`, `NewXAutoPager`, `Next`, `Current`, `Err` and `Index`.
 */
export class PaginationFileService {
  /**
   * @param paginationSchemeService - resolves the written schemes.
   * @param goSourceService - aligns, wraps and imports as gofmt does.
   */
  constructor(
    private readonly paginationSchemeService: PaginationSchemeService,
    private readonly goSourceService: GoSourceService,
  ) {}

  /**
   * Writes the page file.
   *
   * @param context - the SDK.
   * @returns the file, or `null` on v1 (`V1PaginationFileService` writes it) or when no written method is
   *   paginated (A has the package only because its spec paginates, go-output-observed-v1 "Layout").
   */
  buildFile(context: IGoSdkContext): IOutputFile | null {
    const isPaged = listWrittenResources(context.model.resources).some((resource) =>
      listWrittenMethods(resource.methods).some(({ pagination }) => pagination !== null),
    );
    const pages = this.paginationSchemeService.listPages(context);
    if (context.namingContext.surface !== GoSurface.v2 || !isPaged || pages.length === 0) {
      return null;
    }
    const { modulePath } = context;
    const imports = this.goSourceService.renderImports([
      'net/http',
      ...(pages.some(({ offset }) => offset !== null) ? ['strconv'] : []),
      `${modulePath}/internal/apijson`,
      `${modulePath}/internal/requestconfig`,
      `${modulePath}/option`,
      `${modulePath}/packages/param`,
      `${modulePath}/packages/respjson`,
    ]);
    const body = [
      '// aliased to make [param.APIUnion] private when embedding\ntype paramUnion = param.APIUnion',
      '// aliased to make [param.APIObject] private when embedding\ntype paramObj = param.APIObject',
      ...pages.flatMap((page) => [this.renderPage(page), this.renderAutoPager(page)]),
    ].join('\n\n');
    return {
      path: goPaginationFilePath,
      content: `${context.header}package ${goPaginationPackageName}\n\n${imports}${body}\n`,
    };
  }

  /**
   * A page field's tag: `json:"x"`, then `api:"nullable"` when it is nullable (A:pagination.go:24@80df704).
   *
   * @param field - the page field.
   * @returns the struct tag as a Go literal, its wire name escaped (`toGoStringLiteral`).
   */
  private toTag({ wireName, isNullable }: IGoPageField): string {
    return toGoStructTag(
      `json:${toGoStringLiteral(wireName)}${isNullable ? ' api:"nullable"' : ''}`,
    );
  }

  /** A page type with its methods. */
  private renderPage(page: IGoPageScheme): string {
    const { typeName } = page;
    const rows = [
      ...page.fields.map(({ fieldName }) => [fieldName, 'respjson.Field']),
      ['ExtraFields', 'map[string]respjson.Field'],
      ['raw', 'string'],
    ];
    const fields = page.fields.map((field) => ({
      description: null,
      cells: [field.fieldName, field.goType, this.toTag(field)],
    }));
    return [
      `type ${typeName}[T any] struct {`,
      ...this.goSourceService.renderStructFields(fields),
      '\t// JSON contains metadata for fields, check presence with [respjson.Field.Valid].',
      '\tJSON struct {',
      ...this.goSourceService.alignColumns(rows, '\t\t'),
      '\t} `json:"-"`',
      '\tcfg *requestconfig.RequestConfig',
      '\tres *http.Response',
      '}',
      '',
      '// Returns the unmodified JSON received from the API',
      `func (r ${typeName}[T]) RawJSON() string { return r.JSON.raw }`,
      `func (r *${typeName}[T]) UnmarshalJSON(data []byte) error {`,
      '\treturn apijson.UnmarshalRoot(data, r)',
      '}',
      '',
      ...getNextPageDoc,
      `func (r *${typeName}[T]) GetNextPage() (res *${typeName}[T], err error) {`,
      `\tif len(r.${page.itemsFieldName}) == 0 {`,
      '\t\treturn nil, nil',
      '\t}',
      ...this.renderHasNextLines(page.hasNextFieldName),
      ...this.renderCursorLines(page),
      '\tvar raw *http.Response',
      '\tcfg.ResponseInto = &raw',
      '\tcfg.ResponseBodyInto = &res',
      '\terr = cfg.Execute()',
      '\tif err != nil {',
      '\t\treturn nil, err',
      '\t}',
      '\tres.SetPageConfig(cfg, raw)',
      '\treturn res, nil',
      '}',
      '',
      `func (r *${typeName}[T]) SetPageConfig(cfg *requestconfig.RequestConfig, res *http.Response) {`,
      '\tif r == nil {',
      `\t\tr = &${typeName}[T]{}`,
      '\t}',
      '\tr.cfg = cfg',
      '\tr.res = res',
      '}',
    ].join('\n');
  }

  /**
   * The stop on a present, false `has_next_page` after a blank line (A:49-55@80df704); none for an
   * offset page, which has no such field (GG:142-146@b5bb6af9).
   */
  private renderHasNextLines(hasNextFieldName: string | null): string[] {
    return hasNextFieldName === null
      ? []
      : [
          '',
          `\tif r.JSON.${hasNextFieldName}.Valid() && r.${hasNextFieldName} == false {`,
          '\t\treturn nil, nil',
          '\t}',
        ];
  }

  /**
   * The lines that read the cursor and apply it as a query: forward only (A:173-181@80df704), or
   * previous when the request already sent the previous parameter, else next (A:56-75@80df704); an
   * offset page's next offset (`toOffsetNextPageLines`, GG:148-167@b5bb6af9).
   *
   * @throws UnwritableSdkModelException for a cursor page with no next cursor (a form the check missed).
   */
  private renderCursorLines(page: IGoPageScheme): string[] {
    if (page.offset !== null) {
      return toOffsetNextPageLines(page.itemsFieldName, page.offset);
    }
    if (page.next === null) {
      throw new UnwritableSdkModelException(
        goTarget,
        `pagination scheme ${page.typeName}`,
        'its next cursor',
      );
    }
    const apply = (cursor: IGoPageCursor, indent: string): string[] =>
      [
        `next := r.${cursor.fieldName}`,
        'if next == "" {',
        '\treturn nil, nil',
        '}',
        `err = cfg.Apply(option.WithQuery(${toGoStringLiteral(cursor.paramName)}, next))`,
        'if err != nil {',
        '\treturn nil, err',
        '}',
      ].map((line) => `${indent}${line}`);
    if (page.previous === null) {
      const { fieldName, paramName } = page.next;
      return [
        `\tnext := r.${fieldName}`,
        '\tif len(next) == 0 {',
        '\t\treturn nil, nil',
        '\t}',
        '\tcfg := r.cfg.Clone(r.cfg.Context)',
        `\terr = cfg.Apply(option.WithQuery(${toGoStringLiteral(paramName)}, next))`,
        '\tif err != nil {',
        '\t\treturn nil, err',
        '\t}',
      ];
    }
    return [
      '\tcfg := r.cfg.Clone(r.cfg.Context)',
      `\tif r.cfg.Request.URL.Query().Has(${toGoStringLiteral(page.previous.paramName)}) {`,
      ...apply(page.previous, '\t\t'),
      '\t} else {',
      ...apply(page.next, '\t\t'),
      '\t}',
    ];
  }

  /** A page's auto-pager (A:95-138@80df704). */
  private renderAutoPager(page: IGoPageScheme): string {
    const { typeName } = page;
    const pager = `${typeName}AutoPager`;
    return [
      `type ${pager}[T any] struct {`,
      `\tpage *${typeName}[T]`,
      '\tcur  T',
      '\tidx  int',
      '\trun  int',
      '\terr  error',
      '\tparamObj',
      '}',
      '',
      `func New${pager}[T any](page *${typeName}[T], err error) *${pager}[T] {`,
      `\treturn &${pager}[T]{`,
      '\t\tpage: page,',
      '\t\terr:  err,',
      '\t}',
      '}',
      '',
      `func (r *${pager}[T]) Next() bool {`,
      `\tif r.page == nil || len(r.page.${page.itemsFieldName}) == 0 {`,
      '\t\treturn false',
      '\t}',
      `\tif r.idx >= len(r.page.${page.itemsFieldName}) {`,
      '\t\tr.idx = 0',
      '\t\tr.page, r.err = r.page.GetNextPage()',
      `\t\tif r.err != nil || r.page == nil || len(r.page.${page.itemsFieldName}) == 0 {`,
      '\t\t\treturn false',
      '\t\t}',
      '\t}',
      `\tr.cur = r.page.${page.itemsFieldName}[r.idx]`,
      '\tr.run += 1',
      '\tr.idx += 1',
      '\treturn true',
      '}',
      '',
      `func (r *${pager}[T]) Current() T {`,
      '\treturn r.cur',
      '}',
      '',
      `func (r *${pager}[T]) Err() error {`,
      '\treturn r.err',
      '}',
      '',
      `func (r *${pager}[T]) Index() int {`,
      '\treturn r.run',
      '}',
    ].join('\n');
  }
}
