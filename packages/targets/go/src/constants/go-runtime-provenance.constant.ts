import { type IRuntimeProvenanceEntry, RuntimeAdmissionClause } from '@stainlex/writer-kit';

import { GoSurface } from '../enums/go-surface.enum.js';

/** H, hypeman-go v0.21.0: the v2 vintage reproduced (M5 design §3.0.2). */
const hypeman = '@8dd4897';
/** O, OneBusAway go-sdk v1.16.0: the v1 vintage reproduced, and H's for the common files. */
const oneBusAway = '@f279718';
/** A, anthropic-sdk-go v1.31.0: the second, older v2 SDK. */
const anthropic = '@80df704';
/** K, knock-go v1.5.0: the older v1 vintage. */
const knock = '@4b86a0d';
/** L, lithic-go v0.116.0: a second v1 SDK of O's vintage (go-output-observed-v1-3, ON-50). */
const lithic = '@008aeaf';

/**
 * The common runtime: the `runtime/common/` layer, written fresh to H and O, and the two common
 * files the writer builds per SDK (`aliases.go`, `internal/version.go`). A line range is the reference
 * file's; the shipped file is not a copy, and carries no provenance of its own.
 *
 * @remarks
 * Three common files differ between H and O in surface lines, which each surface fills in:
 * `client.go` through its `client` slot (v1 holds pointer services and returns `*Client`, task 455),
 * `requestconfig.go` through the `goSurfaceTemplateSlots` slots (v2's `URLQuery` returns an error,
 * H :118-122, v1's does not, O :119; v1's `UseDefaultParam`, O :196-202), and the root `aliases.go`
 * the writer builds (v1 has only `Error`). O's `interface{}` spellings stay `any`, the same type.
 * `apierror.go` differs throughout (`respjson` in v2, `errorJSON` in v1), so each surface layer has
 * its own.
 */
const commonEntries: readonly IRuntimeProvenanceEntry[] = [
  {
    path: 'aliases.go',
    citation: `H aliases.go:11-17${hypeman}; A aliases.go:11-17${anthropic}; O aliases.go:10${oneBusAway} (v1 holds only Error)`,
    clause: RuntimeAdmissionClause.a,
  },
  {
    path: 'client.go',
    citation: `H client.go:106-142${hypeman}; A client.go:94-128${anthropic}; O client.go:115-182${oneBusAway} (the client slot is written per SDK and surface, and O's interface{} is kept as any, one type)`,
    clause: RuntimeAdmissionClause.a,
  },
  {
    path: 'default_http_client.go',
    citation: `H default_http_client.go:1-30${hypeman}; O default_http_client.go:1-30${oneBusAway}`,
    clause: RuntimeAdmissionClause.a,
  },
  {
    path: 'internal/apiform/form.go',
    citation: `H internal/apiform/form.go:1-5${hypeman}; O internal/apiform/form.go:1-5${oneBusAway}`,
    clause: RuntimeAdmissionClause.a,
  },
  {
    path: 'internal/requestconfig/requestconfig.go',
    citation: `H internal/requestconfig/requestconfig.go:1-642${hypeman} (retries :246-271, :273-326, :363-378, "window" :41, and Clone keeps Body, which H's Clone :575-599 drops, UNCONFIRMED by ruling R33, M18 task 1398, and where H's Clone returns nil for a body it cannot read again, which no pinned GetNextPage checks, the clone carries ErrBodyNotReplayable, returned by its Apply and Execute, UNCONFIRMED by ruling R43); O internal/requestconfig/requestconfig.go:1-646${oneBusAway} (:250-275, :277-330, :367-382, :42, the v1 slots :25, :119, :196-202, the escape-html slot :144, H and A :147, filled from escape_html_in_json, task 457, and O's interface{} at :91, :229, :571 is kept as any, one type); A internal/requestconfig/requestconfig.go:118-122${anthropic}`,
    clause: RuntimeAdmissionClause.a,
  },
  {
    path: 'internal/version.go',
    citation: `H internal/version.go:1-5${hypeman}; O internal/version.go:1-5${oneBusAway} (the version number differs)`,
    clause: RuntimeAdmissionClause.a,
  },
  {
    path: 'internal/testutil/testutil.go',
    citation: `H internal/testutil/testutil.go:1-27${hypeman}; O internal/testutil/testutil.go:1-27${oneBusAway}`,
    clause: RuntimeAdmissionClause.a,
  },
  {
    path: 'option/middleware.go',
    citation: `H option/middleware.go:1-80${hypeman}; O option/middleware.go:1-80${oneBusAway} (the header redaction is H and O, A's older vintage lacks it)`,
    clause: RuntimeAdmissionClause.a,
  },
  {
    path: 'option/requestoption.go',
    citation: `H option/requestoption.go:1-261${hypeman}; O option/requestoption.go:1-262${oneBusAway} (O's interface{} at :171 is kept as any, one type, and WithJSONSet and WithJSONDel discard the request's built body so that Execute attaches the edited one, UNCONFIRMED by ruling R33, M18 task 1398)`,
    clause: RuntimeAdmissionClause.a,
  },
  {
    path: 'option/oauth.go',
    citation: `H internal/requestconfig/requestconfig.go:84${hypeman} (the RequestOptionFunc type the token request's option is built on), H option/requestoption.go:113${hypeman} (WithHeader). Written to the F11 contract (OAuth2 client credentials, F11 contract 6), which none of H, A, L, O and K has, so every identifier is unexported and the file is never a public shape (M5 design 3.0.1, decision 1)`,
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/requestconfig/idempotency.go',
    citation: `H internal/requestconfig/requestconfig.go:71${hypeman} (X-Stainless-Lang is go, the language token of the key stainless-go-retry-<uuid4>). Written to the F12 contract (idempotency key, F12 contract 7), which none of H, A, L, O and K has (L's Idempotency-Key is a header parameter of two methods, L card.go:54-55${lithic}), so the generator is private and never a public shape (M5 design 3.0.1, decision 1)`,
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/requestconfig/finalerror.go',
    citation: `H internal/requestconfig/requestconfig.go:84${hypeman} (the RequestOptionFunc type of the package the error joins). Written to the F11 contract (a failed token request raises the normal error once its own retries are exhausted, F11 contract 6), which none of H, A, L, O and K has. FinalError is exported only inside internal/, so it is never a public shape (M5 design 3.0.1, decision 1)`,
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'internal/requestconfig/defaulttimeout.go',
    citation: `H internal/requestconfig/requestconfig.go:84${hypeman} (the RequestOptionFunc type WithDefaultRequestTimeout is built on). Written to the F12 contract (a 60 s timeout of one attempt, F20 acceptance 4), which none of H, A, L, O and K has, so only the stainlex-defined Go edition ships it. Its exported name lives inside internal/, so it is never a public shape (M5 design 3.0.1, decision 1)`,
    clause: RuntimeAdmissionClause.contract,
  },
  {
    path: 'packages/jsonl/jsonl.go',
    citation: `A betamessagebatch.go:176-193${anthropic} (a bannered file that calls jsonl.NewStream and returns *jsonl.Stream), A packages/jsonl/jsonl.go:13-62${anthropic} (Stream, NewStream, Next, Current, Err and Close, the names and signatures taken). The bodies are written fresh to F14 (contract 6: each line that is not blank one value, the on_event data and fallthrough handlers in its slot), and Close is safe on a stream made with an error (M5 design 3.0.2, clause c, task 456)`,
    clause: RuntimeAdmissionClause.c,
  },
  {
    path: 'internal/requestconfig/security.go',
    citation: `H internal/requestconfig/requestconfig.go:84${hypeman} (the RequestOptionFunc type WithSecurity is built on), H option/requestoption.go:113${hypeman} (WithHeader, whose header WithSecurity deletes for an unselected scheme). Written to the F11 contract (per-endpoint security, F11 contract 5), which none of H, A, L, O and K has. Its exported names live inside internal/, so they are never a public shape (M5 design 3.0.1, decision 1)`,
    clause: RuntimeAdmissionClause.contract,
  },
];

/**
 * v2 files identical in H and A (go-output-observed-v1-2, "Admitted by identity"), by H's line
 * count, which is A's too.
 */
const v2IdenticalFiles: ReadonlyMap<string, number> = new Map([
  ['field.go', 45],
  ['internal/apiform/richparam.go', 20],
  ['internal/apiform/tag.go', 88],
  ['internal/apijson/enum.go', 140],
  ['internal/apijson/field.go', 23],
  ['internal/apijson/port.go', 120],
  ['internal/apijson/subfield.go', 67],
  ['internal/apijson/tag.go', 85],
  ['internal/apijson/union.go', 208],
  ['internal/apiquery/query.go', 55],
  ['internal/apiquery/richparam.go', 19],
  ['internal/apiquery/tag.go', 44],
  ['internal/encoding/json/sentinel/null.go', 46],
  ['internal/paramutil/field.go', 30],
  ['internal/paramutil/union.go', 48],
  ['packages/param/null.go', 19],
  ['packages/param/option.go', 121],
  ['packages/param/param.go', 186],
  ['packages/respjson/respjson.go', 88],
]);

/**
 * v2 files where H is A plus the `typ` field rename, a vintage change also seen K to O in v1: each
 * file's H line count, the two lines of the rename (H's, then A's), and what else A has that is not
 * shipped.
 */
const v2RenameFiles: ReadonlyMap<string, readonly [number, string, string, string]> = new Map([
  ['internal/apiform/encoder.go', [493, '61,79', '61,79', '']],
  [
    'internal/apijson/decoder.go',
    [688, '83,111', '83,111', ", and A's custom-decoder hook :174-190, A's own, is not shipped"],
  ],
  ['internal/apijson/encoder.go', [379, '49,66', '49,66', '']],
  ['internal/apiquery/encoder.go', [394, '32,45', '32,45', '']],
]);

/** v2 files where H is A plus H's skip-compaction option, H's newer vintage (M5 design §3.0.2). */
const v2SkipCompactionPaths: readonly string[] = [
  'internal/encoding/json/opt.go',
  'internal/encoding/json/time.go',
];

/**
 * The Go 1.24.0 `encoding/json` files vendored by `tools/vendor-go-json.mjs` (task 447, design
 * decision 11), with the stainlex edits at H's `SHIM()` and `EDIT` points; each file's upstream and
 * shipped SHA-256 is in `packages/targets/go/vendor-manifest.json`. `true` marks the files H changes
 * against A (H's skip-compaction and `RawMessage` vintage, clause (b)); the rest are identical in H
 * and A.
 */
const v2VendoredGoJsonFiles: ReadonlyMap<string, boolean> = new Map([
  ['decode.go', false],
  ['encode.go', true],
  ['fold.go', false],
  ['indent.go', true],
  ['scanner.go', false],
  ['stream.go', true],
  ['tables.go', false],
  ['tags.go', false],
]);

/**
 * Notes on vendored files whose clause needs one (task 447 review, M1): `indent.go` is admitted
 * under clause (b) for H's `appendCompact` edit, which ships in `opt.go`, so Go's file is unchanged.
 */
const v2VendoredGoJsonNotes: ReadonlyMap<string, string> = new Map([
  ['indent.go', " (shipped unchanged: H's appendCompact edit is carried by opt.go)"],
]);

/**
 * The v2 layer (`runtime/v2/`): written fresh to H (task 446), with Go 1.24.0's `encoding/json`
 * vendored beside it (task 447).
 */
const v2Entries: readonly IRuntimeProvenanceEntry[] = [
  {
    path: 'internal/apierror/apierror.go',
    citation: `H internal/apierror/apierror.go:1-50${hypeman}; A internal/apierror/apierror.go:1-57${anthropic} (A adds RequestID, a hand edit)`,
    clause: RuntimeAdmissionClause.a,
  },
  ...[...v2IdenticalFiles].map(([path, lineCount]) => ({
    path,
    citation: `H ${path}:1-${lineCount}${hypeman}; A ${path}:1-${lineCount}${anthropic}`,
    clause: RuntimeAdmissionClause.a,
  })),
  {
    path: 'packages/ssestream/ssestream.go',
    citation: `H packages/ssestream/ssestream.go:1-181${hypeman} (every event's data decoded, :152-158, the default handler's body); A packages/ssestream/ssestream.go:1-198${anthropic} (A's event switch :153-175 is single-source, go-output-observed-v1-3, so task 456 writes the on_event handlers fresh to F14 in its slot, with the error text of :173, and skips an event with no data, F14 contract 1, and writes the unexported drain, stop, eventError, propertyError and isTruthy, and the done field, fresh to F14 contracts 3 and 1)`,
    clause: RuntimeAdmissionClause.a,
  },
  {
    path: 'internal/apijson/registry.go',
    citation: `H internal/apijson/registry.go:1-51${hypeman}; A internal/apijson/registry.go:1-59${anthropic} (A's RegisterCustomDecoder is A's own, not shipped)`,
    clause: RuntimeAdmissionClause.a,
  },
  ...[...v2RenameFiles].map(([path, [lineCount, hypemanLines, anthropicLines, anthropicNote]]) => ({
    path,
    citation: `H ${path}:1-${lineCount}${hypeman} (the typ field, :${hypemanLines}); A ${path}:${anthropicLines}${anthropic} (the embedded reflect.Type${anthropicNote}); K ${path}${knock}; O ${path}${oneBusAway}`,
    clause: RuntimeAdmissionClause.b,
  })),
  {
    path: 'packages/param/encoder.go',
    citation: `H packages/param/encoder.go:1-109${hypeman} (WithSkipCompaction at :69,99); A packages/param/encoder.go:69,99${anthropic} (no skip-compaction)`,
    clause: RuntimeAdmissionClause.b,
  },
  ...v2SkipCompactionPaths.map((path) => ({
    path,
    citation: `H ${path}${hypeman}; A ${path}${anthropic} (H adds WithSkipCompaction)`,
    clause: RuntimeAdmissionClause.b,
  })),
  ...[...v2VendoredGoJsonFiles].map(([name, changedByH]) => ({
    path: `internal/encoding/json/${name}`,
    citation: `Go 1.24.0 src/encoding/json/${name} (vendored); H internal/encoding/json/${name}${hypeman}; A internal/encoding/json/${name}${anthropic}${v2VendoredGoJsonNotes.get(name) ?? ''}`,
    clause: changedByH ? RuntimeAdmissionClause.b : RuntimeAdmissionClause.a,
  })),
  {
    path: 'internal/encoding/json/shims/shims.go',
    citation: `H internal/encoding/json/shims/shims.go${hypeman}; A internal/encoding/json/shims/shims.go${anthropic} (only the package's role and the two functions the vendored decoder calls are taken from H, the bodies written fresh: task 447 review, M3)`,
    clause: RuntimeAdmissionClause.a,
  },
  {
    path: 'internal/encoding/json/LICENSE',
    citation:
      "Go 1.24.0 LICENSE, from the seeded toolchain module, byte-identical to Go 1.27.3's (task 447, M5 design decision 11)",
    clause: RuntimeAdmissionClause.contract,
  },
];

/** v1 files identical in K, O and L (go-output-observed-v1-3, "v1: K, O and L"). */
const v1IdenticalPaths: readonly string[] = [
  'field.go',
  'internal/apierror/apierror.go',
  'internal/apijson/field.go',
  'internal/apijson/port.go',
  'internal/apijson/registry.go',
  'internal/apiquery/query.go',
  'internal/param/field.go',
];

/**
 * v1 files where O is K plus O's codec deltas: the `typ` rename, explicit returns, the `api` tag
 * read by `parseApiStructTag`, `EscapeSJSONKey` and the `indices` query format. The first four are
 * also H's against A or K, a vintage change; L is O in each (ON-50).
 */
const v1CodecDeltaPaths: readonly string[] = [
  'internal/apiform/encoder.go',
  'internal/apiform/tag.go',
  'internal/apijson/encoder.go',
  'internal/apijson/tag.go',
  'internal/apiquery/encoder.go',
  'internal/apiquery/tag.go',
];

/** The v1 layer (`runtime/v1/`): written fresh to O, the v1 vintage reproduced. */
const v1Entries: readonly IRuntimeProvenanceEntry[] = [
  ...v1IdenticalPaths.map((path) => ({
    path,
    citation: `O ${path}${oneBusAway}; K ${path}${knock}; L ${path}${lithic}`,
    clause: RuntimeAdmissionClause.a,
  })),
  ...v1CodecDeltaPaths.map((path) => ({
    path,
    citation: `O ${path}${oneBusAway}; K ${path}${knock}; L ${path}${lithic}; H ${path}${hypeman}`,
    clause: RuntimeAdmissionClause.b,
  })),
  {
    path: 'internal/apijson/decoder.go',
    citation: `O internal/apijson/decoder.go:1-670${oneBusAway} (the strict-mode guard :617-619, which L drops); K internal/apijson/decoder.go:1-670${knock}; H internal/apijson/decoder.go:630${hypeman}`,
    clause: RuntimeAdmissionClause.b,
  },
];

/**
 * The Go runtime provenance manifest (review focus 5), by surface: one entry per runtime file the
 * Go writer ships on that surface, with its citation and the clause that admits it, `aliases.go`
 * and `internal/version.go` included (`GoClientFileService` builds those per SDK).
 * `runtime-provenance.spec.ts` fails when a shipped runtime file has no entry, or an entry names a
 * file that is not shipped.
 */
export const goRuntimeProvenance: Readonly<Record<GoSurface, readonly IRuntimeProvenanceEntry[]>> =
  {
    [GoSurface.v1]: [...commonEntries, ...v1Entries],
    [GoSurface.v2]: [...commonEntries, ...v2Entries],
  };
