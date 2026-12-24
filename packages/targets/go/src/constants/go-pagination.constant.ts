import type { IGoDeclaredName } from '../interfaces/i-go-declared-name.js';
import type { IGoPageScheme } from '../interfaces/i-go-page-scheme.js';

/** The package scope the page types are declared in, for the name-clash check. */
export const goPaginationPackageScope = 'package pagination';

/** The page file's path, as in A and L (A:packages/pagination/pagination.go@80df704). */
export const goPaginationFilePath = 'packages/pagination/pagination.go';

/** The package's name and the identifier a generated file imports it by. */
export const goPaginationPackageName = 'pagination';

/**
 * The names the package declares beside the page types: the two aliases every page file starts with
 * (A:pagination.go:15-19@80df704).
 */
export const goPaginationFixedNames: readonly string[] = ['paramUnion', 'paramObj'];

/**
 * The members of a page type besides its response fields (A:pagination.go:21-93@80df704): the
 * metadata, the unmarshalling and paging methods, and the private request state; and the metadata
 * struct's own `ExtraFields` and `raw` beside one member per field (A:27-34; on v1 the `…JSON`
 * struct, v1-pagination-file.service.ts), which a field of that name would declare twice.
 */
export const goPageMemberNames: readonly string[] = [
  'JSON',
  'RawJSON',
  'UnmarshalJSON',
  'GetNextPage',
  'SetPageConfig',
  'ExtraFields',
  'raw',
];

/**
 * The members of a struct a page holds besides its fields (GG:pagination.go:961-975@b5bb6af9): the
 * metadata and the unmarshalling methods, and the metadata struct's `ExtraFields` and `raw`
 * (GG:965-966).
 */
export const goPageStructMemberNames: readonly string[] = [
  'JSON',
  'RawJSON',
  'UnmarshalJSON',
  'ExtraFields',
  'raw',
];

/**
 * Lists the names the pages declare, for the name-clash check, the same on both surfaces: each page
 * type, its auto-pager and constructor, each struct a page holds (task 1397), and the members of each
 * (`goPageMemberNames`, `goPageStructMemberNames`; on v1 `RawJSON` sits on the metadata struct,
 * which also holds every field, so it clashes the same way).
 *
 * @param pages - the written pages.
 * @returns the names, each with its scope and the scheme that declares it.
 */
export const listPageDeclaredNames = (pages: readonly IGoPageScheme[]): IGoDeclaredName[] =>
  pages.flatMap(({ typeName, fields, structs }) => {
    const source = `pagination scheme ${typeName}`;
    const members = [...fields.map(({ fieldName }) => fieldName), ...goPageMemberNames];
    return [
      ...[typeName, `${typeName}AutoPager`, `New${typeName}AutoPager`].map((name) => ({
        scope: goPaginationPackageScope,
        name,
        source,
      })),
      ...members.map((name) => ({ scope: `type ${typeName}`, name, source })),
      ...structs.flatMap((struct) => [
        { scope: goPaginationPackageScope, name: struct.typeName, source },
        ...[...struct.fields.map(({ fieldName }) => fieldName), ...goPageStructMemberNames].map(
          (name) => ({ scope: `type ${struct.typeName}`, name, source }),
        ),
      ]),
    ];
  });

/**
 * The locals a paged method's body declares beside the unpaged ones (A:messagebatch.go:84-95@80df704):
 * the raw response, the request config and the package it names. A path argument called any of them
 * fails to compile.
 */
export const goPagedMethodScopeNames: readonly string[] = ['raw', 'cfg', goPaginationPackageName];

/**
 * The suffix of a paged method's auto-paging twin (A:messagebatch.go:105@80df704, K:user.go:169@4b86a0d);
 * UNCONFIRMED for a paged method not named `list` or `list_*`, which no pin shows.
 */
export const goAutoPagingSuffix = 'AutoPaging';
