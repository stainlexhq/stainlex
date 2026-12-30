import { ParityCheckKind, ParityCheckStatus } from '@stainlex/migrate';

import type { IParityExpectation } from './interfaces/i-parity-expectation.js';
import { anthropicGoReownedReason, phase3Owner, wireReownedReason } from './parity-run-support.js';

/**
 * Why OneBusAway's seven check-2 rows are phase 3's: a measured runtime-generation difference, not a
 * writer row. Every pinned v1 runtime spells the empty interface `interface{}` in the client's request
 * methods and `option.WithJSONSet` (O client.go:153, option/requestoption.go:171@f279718, `go 1.22`;
 * L client.go:171, option/requestoption.go:171@008aeaf, `go 1.22`; K client.go:111,
 * option/requestoption.go:170@4b86a0d, `go 1.21`), and every pinned v2 runtime spells it `any`
 * (H client.go:113, option/requestoption.go:171@8dd4897, `go 1.24.0`; A client.go:101,
 * option/requestoption.go:171@80df704, `go 1.23.0`). stainlex's common runtime keeps `any` on both
 * surfaces, one type (`goSurfaceTemplateSlots`). The split follows the runtime generation, not the
 * release date: O (2026-08-23) is later than H (2026-07-28).
 */
const runtimeSpellingReason =
  "A measured runtime-generation difference: in the client's request methods and `option.WithJSONSet`, the pinned v1 runtimes (O, L, K) spell the empty interface `interface{}`, the newer v2 runtimes (H, A) spell it `any`, and stainlex's common runtime keeps `any`, the same type; owned by phase 3 (task 639 controller ruling, 2026-12-05).";

/**
 * The Go parity proof's verdicts (task 635, 2026-12-04), one per checked Go row of the fixture matrix,
 * in its order. Every Go build refuses, so no check runs on any of them. A refusing code is a fix row
 * for the M7 fix rounds (tasks 636–639): each `Unsupported/NotYetWritten` names F23 (M5), a phase 2
 * owner, so none is re-owned under D107. A round that changes a verdict updates its entry here. The
 * per-code messages are in `test/parity/results/go/<fixture>/build-refusal.json`, and held exactly by
 * `go-parity-refusals.ts`.
 *
 * Fix round 1, Go part A (task 636, 2026-12-04): formats and maps write, so anthropic falls from 162 to
 * 144, hypeman from 104 to 9 and OneBusAway from 60 to 36 `Unsupported/NotYetWritten`; no new refusal
 * surfaced. Every Go build still refuses, so no check runs.
 *
 * Fix round 1, Go part B (task 636, 2026-12-05): v2 inline objects write, so anthropic falls to 142 and
 * hypeman to 6; OneBusAway stays at 36. No new refusal surfaced; every Go build still refuses.
 *
 * Fix round 1, Go B2 (task 636, 2026-12-05): sub-resources write on both surfaces, with v2 path fields.
 * Hypeman falls to 5 (its `instances` sub-resources). Anthropic's 70 models declared in sub-resources
 * and its two sub-resource refusals go (72), but the sub-resources' methods are now inspected and add 93
 * refusals of shapes already refused elsewhere (headers, bodies, responses, pagination items), so
 * anthropic rises from 142 to 163. OneBusAway stays at 36, its two `$shared` models now described as
 * declared outside a written resource. Every Go build still refuses.
 *
 * Fix round 1, Go B3 (task 636, 2026-12-05): a v2 method's response that no model declares is written
 * as its own struct, `<Service><Method>Response` (H's `HealthCheckResponse`, A's
 * `BetaSkillNewResponse`). Anthropic's 13 `its response` refusals go (163 to 150) and hypeman's one
 * (5 to 4); OneBusAway stays at 36 (v1). No new refusal surfaced; every Go build still refuses.
 *
 * Fix round 1, Go B3-v1 (task 636, 2026-12-05): v1 writes `shared/shared.go`, so OneBusAway's two
 * `$shared` models are placed (36 to 34); v1 inline objects write, so `References`' six
 * properties go (34 to 28); a v1 method's own response struct embedding its composed model
 * writes, so the 28 `allOf` responses go (28 to 0). No new refusal surfaced. GO1's README
 * pagination slot is a Warning since task 636's Python part, so OneBusAway builds and reaches checks.
 *
 * Fix round 3, Go (task 638, 2026-12-05): a baseline test that fails its own compile step is no
 * regression, so OneBusAway's `internal/apijson/json_test.go` (`go vet`: "struct field JSON repeats
 * json tag") is listed as `failingOnBaseline` and check 1 loses it; a plural `ids` word is written
 * whole (`RouteIDs`, `RouteIDsForAgency`), which removes check 1's other two rows (the
 * `routeidsforagency` and `stopidsforagency` tests); a resource's methods are written in the Go SDKs'
 * order. Together they take check 2 from 101 to 7 rows. Check 1 passes (0).
 *
 * Fix round 4, Go B5 (task 639, 2026-12-05): an optional enum inside a body object is a validated
 * `string`, a map or list of inline objects is `map[string]` / `[]` of its singular struct, and a raw
 * body beside query params is H's `NewFromArchive` form, so hypeman's four refusals go (4 to 0) and
 * hypeman-go builds for the first time. Check 1 fails with 20 rows (casing `CPUs`/`MemoryMB`, the
 * `<Method>Streaming` of `instances.logs`, a named whole body as a params field such as
 * `StandbyInstanceRequest`, and `lib/cp_test.go`'s hand-written helpers); check 2 fails with 104
 * rows; check 3 does not run (check 1's compile step failed). These are new fix rows, recorded, not
 * fixed in this round. Anthropic stays at 150.
 *
 * Fix round 4, Go B4 headers (task 639, 2026-12-05): a header the client sends itself (a default
 * header, or the API key's header) is no params field, as in A, so anthropic's 33 `anthropic-version`
 * and 22 `x-api-key` refusals go, and with them the 4 `anthropic-beta` "second header" refusals
 * (150 to 91). No new refusal surfaced; anthropic still refuses, so no check runs on it.
 *
 * Fix round 4, Go 4b custom code (task 639, 2026-12-05): the Go route lays the baseline's `lib/` over
 * the new SDK as the TypeScript route lays its custom code (P5), so hypeman's 10 `lib/cp_test.go`
 * check-1 rows and its 45 `lib` surface rows go (check 2: 104 to 59). The laid `lib/` imports modules
 * the new SDK's `go.mod` does not require (go-containerregistry, gorilla/websocket); `-mod=mod` resolves
 * them, and the modules they need in turn, at the versions their own `go.mod` files ask for, not at H's
 * `go.mod` pins and `replace`. Two of those transitive versions are not in the seeded module cache:
 * docker/cli v29.0.3 (H `replace`s it with v29.2.0, go.mod:59@8dd4897) and otel v1.36.0 (H pins
 * v1.38.0). So check 1 gains one row, "the baseline check" (20 to 11).
 *
 * Fix round 4, Go 4b casing (task 639, 2026-12-05): `mb` is a Go initialism and `cpus` is `CPUs`
 * (H:build.go:253, 267, resource.go:89@8dd4897), so check 1 loses `CPUs`, `MemoryMB` and
 * `resource_test.go`'s "too many errors" (11 to 8) and check 2 `BuildNewParams`' four casing rows and
 * `GPUProfile`'s `FramebufferMB` rename and JSON change (59 to 53).
 *
 * Fix round 4, Go 4b whole bodies (task 639, 2026-12-05): a JSON body that is a `$ref` to a model the
 * config declares is held whole, as H's `InstanceStandbyParams.StandbyInstanceRequest`
 * (`findWholeBodyModelName`), and its model is written in its params form only. Hypeman's three
 * such bodies (`StandbyInstanceRequest`, `SetSnapshotScheduleRequest`, `MemoryReclaimRequest`) take
 * check 1 from 8 to 2 rows (`LogsStreaming` and "the baseline check" are left) and check 2 from 53
 * to 18.
 *
 * Fix round 4, Go 4b unconfigured streams (task 639, 2026-12-05): a `text/event-stream` response
 * with no `streaming` block streams on v2 (`IMethodModel.unconfiguredEventStream`), as H's
 * `LogsStreaming` (a `string` event) and `EventsStreaming` do, so check 1 loses `LogsStreaming`
 * (2 to 1) and check 2 the four `Logs` / `Events` rows (18 to 14). Check 1's one row left is the
 * custom code's modules ("the baseline check"), so check 3 still does not run.
 *
 * Fix round 4b, TypeScript (task 639, 2026-12-05): the shared model keeps the name of a model named like
 * its own resource's class (F7, H-M7 7), as hypeman-go `resource.go:349` does, so hypeman-go loses its
 * two `Resources2` rows (check 2, 14 to 12 once merged after Go 4b, 2026-12-06). Re-recorded with the
 * TypeScript round that moved it.
 *
 * Fix round 4, Go 4c (task 639, 2026-12-06): a user's `go.mod` lines survive regeneration (they are
 * merged, not overwritten; go-output-observed-v1-20 section 1), so the Go route carries into the new
 * `go.mod` each baseline `require` and `replace` line it lacks once `lib/` is laid
 * (`carryGoModuleRequirements`). Go then selects H's pinned docker/cli v29.2.0 and otel v1.38.0,
 * already seeded (D106), so nothing is seeded and check 1 passes (1 to 0). Check 3 runs for the
 * first time and finds one row, the empty baseline recording that D108 gives to phase 3 (0 to 1).
 * `packages/param.EscapeSJSONKey` is spelled on one line as A, H and P spell it (encoder.go:20 at
 * their pins), so check 2 loses it (14 to 13).
 *
 * Fix round 4c, fix round 1 (task 639, 2026-12-06), re-measured after merging p2-integration
 * `3f9eb705`, which brings TS 4b's rule that a model named like its own top-level resource's class
 * keeps its name: hypeman-go's `Resources2` and `ResourceService#Get` rows go, so check 2 is 11 (the
 * 13 of round 4c less those two). Measured side effects of the carry under `-mod=mod`, which no check
 * compares: Go raises the head's `go` line from 1.22 to 1.24.0, and the 41 carried requirements H
 * marks `// indirect` lose that marker (go-output-observed-v1-20 section 1).
 *
 * Fix round 4d, Go (task 639, 2026-12-06): Go never takes the SDK model's class-clash rename, as
 * H's `SnapshotSchedule` (instance.go:1184@8dd4897) and K's `ChannelData`
 * (recipientchanneldata.go:34@4b86a0d) show beside their `…Service` (controller ruling; TypeScript
 * keeps its rename). The Go target writes each model under `nameBeforeClassRename`
 * (`GoNamingService.toModelWithDeclaredClassNames`), so hypeman-go loses `SnapshotSchedule2` and the two
 * `InstanceSnapshotScheduleService` signatures (check 2, 11 to 8). The 8 left are the declared models
 * no method reaches (go-output-observed-v1-23 section 2).
 *
 * Fix round 4d, fix round 1 (task 639, 2026-12-06): the user's D113 has Go leave out a declared
 * model no method reaches unless `force_generation` keeps it (`IModelDefinition.isReachedByMethod`,
 * `isWrittenModel`), as H leaves out `BuildPolicy` and `PortMapping` (H stainless.yml:90,
 * 196@ebac695). Check 2 loses their 8 rows (8 to 0) and passes, so only check 3's D108 row is left.
 * anthropic's refusals fall from 91 to 81: its derived config links no `stream_event_model`, so the
 * stream event models (`MessageStreamEvent` and its members) and the deltas only they reach are
 * unreached and left out, though A writes them (its real config is not published).
 * Parity round 5, fix round 1 (2026-12-06): by user decision D112, anthropic-go is owned by phase 3. Its 91 refusals
 * stay recorded; writing them would still leave check 1 failing on hand edits inside generated files.
 *
 * Named difference (R-K, 2026-12-26), which no check compares, since none reads a method's body: `Accept` on a
 * binary response. A sends `application/binary` for its `application/octet-stream` download
 * (A:betafile.go:94@80df704); stainlex asks for the spec's own type, as its TypeScript and Python SDKs do,
 * because a server that checks `Accept` refuses A's with 406.
 */
export const goParityExpectations: readonly IParityExpectation[] = [
  {
    fixtureId: 'anthropic-sdk-go-1.31.0',
    // 81 → 75 (2026-12-24): M18 tasks 1421 to 1423, 1431 and 1434 lift six refusals (`go-parity-refusals.ts`).
    // 75 → 71 (2026-12-30): inline enums and objects in request models are written, and what is left is named by field.
    refusingCodes: [{ code: 'Unsupported/NotYetWritten', count: 71 }],
    checkStatuses: [],
    differenceCounts: [],
    owner: phase3Owner,
    ownerReason: anthropicGoReownedReason,
    ownersByCheck: [],
  },
  {
    fixtureId: 'hypeman-go-0.21.0',
    refusingCodes: [],
    // Builds since task 639 (2026-12-05). Check 1 passes and check 3 runs since round 4c
    // (2026-12-06); check 2 passes since round 4d fix round 1 (D113, 2026-12-06); check 3's one
    // row is the empty baseline recording, phase 3's under D108.
    checkStatuses: [ParityCheckStatus.passed, ParityCheckStatus.passed, ParityCheckStatus.failed],
    differenceCounts: [0, 0, 1],
    owner: null,
    ownerReason: null,
    ownersByCheck: [
      { check: ParityCheckKind.wire, owner: phase3Owner, ownerReason: wireReownedReason },
    ],
  },
  {
    fixtureId: 'onebusaway-go-1.16.0',
    refusingCodes: [],
    // Builds (2026-12-05). Check 1 passes (round 3). Check 2: 7 rows, all the runtime's `interface{}`
    // spelled `any` in the new SDK (`Client#Get`, `Post`, `Put`, `Patch`, `Delete`, `Execute`,
    // `option.WithJSONSet`). Tier C: no check 3.
    checkStatuses: [ParityCheckStatus.passed, ParityCheckStatus.failed, ParityCheckStatus.notRun],
    differenceCounts: [0, 7, 0],
    owner: phase3Owner,
    ownerReason: runtimeSpellingReason,
    ownersByCheck: [],
  },
];
