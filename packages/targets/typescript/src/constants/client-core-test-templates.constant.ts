import { ClientCoreTestSlot } from '../enums/client-core-test-slot.enum.js';
import type { IClientCoreTestTemplate } from '../interfaces/i-client-core-test-template.js';
import {
  isQueryStringLibraryShipped,
  isScalarQueryEncoderShipped,
} from './query-string-library.constant.js';

/**
 * The client-core test templates every SDK ships under `tests/`, in path order so the output never
 * depends on the file system (P3). A template gains its file here, with the slots it marks.
 *
 * `index.test.ts`, `buildHeaders.test.ts` and `stringifyQuery.test.ts` are named as the reference SDK
 * names its own. `retries.test.ts`, `idempotency.test.ts` and `pagination.test.ts` have no reference
 * counterpart (the reference keeps retries and idempotency in `index.test.ts`, and its
 * `responses.test.ts` tests request IDs, so that name stays free): their names are UNCONFIRMED and
 * await the user's confirmation.
 */
export const clientCoreTestTemplates: readonly IClientCoreTestTemplate[] = [
  { path: 'buildHeaders.test.ts', slots: [] },
  {
    path: 'idempotency.test.ts',
    slots: [
      ClientCoreTestSlot.testClientImport,
      ClientCoreTestSlot.testClientOptions,
      ClientCoreTestSlot.testIdempotencyHeader,
    ],
    isWrittenFor: (model) => model.client.idempotencyHeader !== null,
  },
  {
    path: 'index.test.ts',
    slots: [
      ClientCoreTestSlot.testClientImport,
      ClientCoreTestSlot.testClientOptions,
      ClientCoreTestSlot.testEnvironmentVariables,
    ],
  },
  {
    path: 'pagination.test.ts',
    slots: [ClientCoreTestSlot.testClientImport, ClientCoreTestSlot.testClientOptions],
    isWrittenFor: (model) => model.paginationSchemes.length > 0,
  },
  {
    path: 'retries.test.ts',
    slots: [ClientCoreTestSlot.testClientImport, ClientCoreTestSlot.testClientOptions],
  },
  {
    path: 'stringifyQuery.test.ts',
    slots: [],
    isWrittenFor: (model) =>
      !isQueryStringLibraryShipped(model) && !isScalarQueryEncoderShipped(model),
  },
  {
    path: 'stringifyQuery.test.ts',
    sourcePath: 'stringifyQuery-qs.test.ts',
    slots: [],
    isWrittenFor: isQueryStringLibraryShipped,
  },
  {
    path: 'stringifyQuery.test.ts',
    sourcePath: 'stringifyQuery-scalar.test.ts',
    slots: [],
    isWrittenFor: isScalarQueryEncoderShipped,
  },
];
