import type { IOutputFile } from '@stainlex/writer-kit';

import { listPageImports, toNextPageLines } from '../constants/go-page-navigation.constant.js';
import {
  goPaginationFilePath,
  goPaginationPackageName,
} from '../constants/go-pagination.constant.js';
import {
  listWrittenMethods,
  listWrittenResources,
} from '../constants/go-written-scope.constant.js';
import { toGoStringLiteral, toGoStructTag } from '../constants/go-string-literal.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type {
  IGoPageField,
  IGoPageScheme,
  IGoPageStructShape,
} from '../interfaces/i-go-page-scheme.js';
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
 * - **`GetNextPage`** opens with its kind's lines (`toNextPageLines`, the same module on both
 *   surfaces), then sends the request (A:76-84).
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
      ...listPageImports(pages, modulePath),
      `${modulePath}/packages/param`,
      `${modulePath}/packages/respjson`,
    ]);
    const body = [
      '// aliased to make [param.APIUnion] private when embedding\ntype paramUnion = param.APIUnion',
      '// aliased to make [param.APIObject] private when embedding\ntype paramObj = param.APIObject',
      ...pages.flatMap((page) => [
        ...page.structs.map(({ typeName, fields, isGeneric }) =>
          this.renderStruct(typeName, fields, { isGeneric, isPage: false }),
        ),
        this.renderPage(page),
        this.renderAutoPager(page),
      ]),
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
  private toTag({ wireName, isNullable, isInline }: IGoPageField): string {
    if (isInline) {
      return toGoStructTag('json:",inline"');
    }
    return toGoStructTag(
      `json:${toGoStringLiteral(wireName)}${isNullable ? ' api:"nullable"' : ''}`,
    );
  }

  /**
   * A struct with its `respjson` metadata, `RawJSON` and `UnmarshalJSON`: a holder as GG's
   * `OffsetPageCDNLogsMeta` (GG:pagination.go:961-975@b5bb6af9), generic when it holds the items
   * (CG's shape, CG:pagination.go:17-36@08b721e2, composed on v2, UNCONFIRMED); a page as A's,
   * with its private `cfg` and `res` (A:pagination.go:21-43@80df704).
   *
   * @param typeName - the struct's name.
   * @param structFields - its fields, in config order.
   * @param shape - whether it takes the type parameter `T`, and whether it is a page type.
   * @returns the declarations.
   */
  private renderStruct(
    typeName: string,
    structFields: readonly IGoPageField[],
    { isGeneric, isPage }: IGoPageStructShape,
  ): string {
    const name = isGeneric ? `${typeName}[T]` : typeName;
    const rows = [
      ...structFields.map(({ fieldName }) => [fieldName, 'respjson.Field']),
      ['ExtraFields', 'map[string]respjson.Field'],
      ['raw', 'string'],
    ];
    const fields = structFields.map((field) => ({
      description: null,
      cells: [field.fieldName, field.goType, this.toTag(field)],
    }));
    return [
      `type ${isGeneric ? `${typeName}[T any]` : typeName} struct {`,
      ...this.goSourceService.renderStructFields(fields),
      '\t// JSON contains metadata for fields, check presence with [respjson.Field.Valid].',
      '\tJSON struct {',
      ...this.goSourceService.alignColumns(rows, '\t\t'),
      '\t} `json:"-"`',
      ...(isPage ? ['\tcfg *requestconfig.RequestConfig', '\tres *http.Response'] : []),
      '}',
      '',
      '// Returns the unmodified JSON received from the API',
      `func (r ${name}) RawJSON() string { return r.JSON.raw }`,
      `func (r *${name}) UnmarshalJSON(data []byte) error {`,
      '\treturn apijson.UnmarshalRoot(data, r)',
      '}',
    ].join('\n');
  }

  /** A page type with its methods. */
  private renderPage(page: IGoPageScheme): string {
    const { typeName } = page;
    return [
      this.renderStruct(typeName, page.fields, { isGeneric: true, isPage: true }),
      '',
      ...getNextPageDoc,
      `func (r *${typeName}[T]) GetNextPage() (res *${typeName}[T], err error) {`,
      ...toNextPageLines(page, GoSurface.v2),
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
