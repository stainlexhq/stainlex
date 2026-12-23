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
 * metadata, the unmarshalling and paging methods, and the private request state.
 */
export const goPageMemberNames: readonly string[] = [
  'JSON',
  'RawJSON',
  'UnmarshalJSON',
  'GetNextPage',
  'SetPageConfig',
];

/**
 * The members of a struct a page holds besides its fields (GG:pagination.go:961-975@b5bb6af9): the
 * metadata and the unmarshalling methods.
 */
export const goPageStructMemberNames: readonly string[] = ['JSON', 'RawJSON', 'UnmarshalJSON'];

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
