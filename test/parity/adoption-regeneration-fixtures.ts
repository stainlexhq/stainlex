import { AcceptedDriftKind } from '@stainlex/migrate';

import { ConflictMeasurementVerdict } from './enums/conflict-measurement-verdict.enum.js';
import type { IAdoptionRegenerationFixture } from './interfaces/i-adoption-regeneration-fixture.js';
import type { IUnadoptedFixture } from './interfaces/i-unadopted-fixture.js';
import { phase3Owner, referenceCache } from './parity-run-support.js';

/**
 * Why a fixture is not adopted though its writer is shipped (Python 520-P, Go 520-G; checked
 * 2026-12-06): its pinned tree holds no `.release-please-manifest.json` and no
 * `release-please-config.json`, so there is no release state to adopt or continue from, and a
 * manifest and config written for the test would be invented, not observed.
 */
const noReleaseStateReason =
  'The writer is shipped (Python 520-P, Go 520-G), but the pinned tree holds no .release-please-manifest.json and no release-please-config.json, so adoption has no release state to carry across and the release PR has no manifest to continue from; writing them for the test would invent them.';

/** Why isaacus is not adopted yet: both its SDKs were refused (D107) until F46's T4. */
const isaacusReason =
  'Builds since 2027-01-01 (F46 T4): its last refused key is honoured. Its parity is not measured yet, so it is not adopted yet.';

/** Who supplies a pin that carries its release files. */
const releaseStateOwner =
  'Fixture re-pin (M7 close): pin an SDK commit that holds its release-please files, then add it here';

/**
 * The adoption fixtures task 641 adopts and regenerates 10 times: every matrix row marked `adopt`
 * whose target `stainlex adopt` builds today (lumaai since task py-adopt, hypeman-go since task
 * go-regens, both 2026-12-06).
 *
 * @remarks
 * hypeman-ts's real C0 is `src/lib/` (`cp.ts`, `push.ts`, `index.ts`, laid from the pin); the TypeScript
 * overlay is laid as well, because the real C0 holds only new files and so could never conflict.
 * The layout is constructed (ON-13 item 3: the branches are not fetched; no network beyond localhost).
 * `pinnedTreeRefusals` is what refuses a real `adopt` of the pinned tree: 126 on 5571e391 (observed
 * 2026-12-05, 142 before the TypeScript check-2 work merged). Since 2027-01-02 the differences of the
 * accepted kinds refuse nothing; `pinnedTreeAcceptedCounts` counts them.
 */
export const adoptionRegenerationFixtures: IAdoptionRegenerationFixture[] = [
  {
    fixtureId: 'hypeman-ts-22f83f9d',
    specPath: `${referenceCache}/hypeman-9f6b1712-openapi.yaml`,
    configPath: 'test/fixtures/config/real/kernel-hypeman-9f6b1712/stainless.yml',
    pinnedTree: `${referenceCache}/hypeman-ts-22f83f9d-source`,
    target: 'typescript',
    productionRepo: 'kernel/hypeman-ts',
    realCustomDirectories: ['src/lib'],
    overlayLanguage: 'typescript',
    sourcePathPattern: /^src\//u,
    // Its config also has a `go` target (kernel/hypeman-go), which this repository does not hold and
    // which `build --integrate` builds since the Go writer shipped (520-G).
    selectedTargets: ['typescript'],
    specPatchVariants: [],
    releaseFiles: ['.release-please-manifest.json', 'release-please-config.json', 'CHANGELOG.md'],
    expectedCustomPaths: [
      'README.md',
      'src/lib/cp.ts',
      'src/lib/push.ts',
      'src/lib/index.ts',
      'src/lib/adoption-greeting.ts',
    ],
    unresolvedPackages: ['ws', 'dockerode', 'tar-stream'],
    checkerPythonMinor: null,
    // Observed: no SDK source file changes when the anchor operation's description changes.
    isOperationDescriptionWritten: false,
    // Observed: patch 10 marks the anchor operation deprecated in its resource file.
    isOperationDeprecationWritten: true,
    regenerationRefusal: null,
    // Patch 09 changes the line the overlay edited, by design.
    conflictedRegenerations: [9],
    conflictVerdict: ConflictMeasurementVerdict.thin,
    // 126 → 82 after merging TypeScript round 4b (observed 2026-12-06, task py-adopt fix round 1); 82 → 81
    // (parity round 5, `Resources#gpu`); 81 → 75 (H5, 2026-12-06: `instances.logs` and `builds.events` stream, and
    // `InstanceLogsResponse` is exported, as the pinned tree has them); 75 → 63 (2026-12-24, M18 task 1325:
    // the map `credentials` holds the named `InstanceCreateParams.Credentials` and its nested types, as the
    // pinned tree has them; the same 12 rows the M7 parity proof's check 2 drops); 63 → 52 (measured 2027-01-01,
    // F46: the model `SnapshotSchedule` keeps its name beside the sub-resource class of that name, H-M7 7; the
    // same 11 rows check 2 drops, 61 → 50). 52 → 2 (expected, not measured, 2027-01-02): check 2's rows
    // are accepted by kind (D277, D279), one fewer since `typeof toFile` reads as the function. Left is
    // check 1, which `adopt` compiles without the baseline's test toolchain: by task 633's rows H2 and H3,
    // `tests/qs/stringify.test.ts` (`iconv-lite`) and `tests/lib/push.test.ts` (the custom `src/lib`).
    pinnedTreeRefusals: [{ code: 'Adoption/PublicSurfaceDrift', count: 2 }],
    pinnedTreeAcceptedCounts: [
      [AcceptedDriftKind.errorRequestId, 12],
      [AcceptedDriftKind.promiseRequestId, 6],
      [AcceptedDriftKind.sendingType, 10],
      [AcceptedDriftKind.optionalArgument, 2],
      [AcceptedDriftKind.addition, 18],
      [AcceptedDriftKind.compatible, 1],
    ],
    layoutNote:
      "constructed: G0 is stainlex's own build of the pinned spec and config at the manifest version 0.2.2; N0 is G0 plus the real src/lib and the synthetic TypeScript overlay, then the pinned release files, tagged v0.2.2. G0's build and every regeneration take --target typescript (D110; since 520-G, 2026-12-06)",
  },
  {
    fixtureId: 'lumaai-python-6360134a',
    specPath: `${referenceCache}/lumaai-5834633b-openapi.yaml`,
    configPath: `${referenceCache}/lumaai-5834633b-openapi.stainless.yml`,
    pinnedTree: `${referenceCache}/lumaai-python-6360134a-source`,
    target: 'python',
    productionRepo: 'lumalabs/lumaai-python',
    realCustomDirectories: ['src/lumaai/lib', 'src/luma_ai/lib'],
    overlayLanguage: 'python',
    sourcePathPattern: /^src\//u,
    // Its config also has a `node` target (lumalabs/lumaai-node), which this repository does not hold.
    selectedTargets: ['python'],
    // User decision 2026-12-06 (M7 close triage B-6 (a)): patch 07 is the Python variant.
    specPatchVariants: [
      {
        replacedFile: '07-add-optional-header.yml',
        variantFile: 'python/07-add-optional-query-flag.yml',
        reason:
          'The shared patch 07 adds a scalar header parameter, which no pinned Stainless Python SDK shows, so the Python writer refuses it ("a header parameter", F22, UNCONFIRMED); that refusal stays, owned by phase 3. By the user decision of 2026-12-06 (M7 close triage B-6 (a)), lumaai takes a comparable request-side addition in a shape a pin shows: an optional boolean query parameter beside the body. honcho-python shows query arguments beside a body (H resources/workspaces/workspaces.py:138-140@9be4f05) and an optional boolean query argument, reverse, beside a body (H resources/workspaces/sessions/messages.py:189-193@9be4f05).',
      },
    ],
    releaseFiles: ['.release-please-manifest.json', 'release-please-config.json', 'CHANGELOG.md'],
    expectedCustomPaths: [
      'README.md',
      'src/lumaai/lib/.keep',
      'src/luma_ai/lib/.keep',
      'src/lumaai/lib/adoption_greeting.py',
    ],
    unresolvedPackages: [],
    // G0's `.python-version` (3.9.18). Without the venv the vet's pyright cannot resolve pytest,
    // respx, nox or httpx_aiohttp, and a regeneration that adds a test opens a review whose
    // resolution can never land (observed 2026-12-06).
    checkerPythonMinor: '3.9',
    // Observed 2026-12-06 (task patch07): the Python writer writes the anchor operation's
    // description into its method docstring, so patch 08 changes a source file.
    isOperationDescriptionWritten: true,
    // Observed 2026-12-06 (task patch07): patch 10 changes no SDK source file; the Python writer
    // writes no deprecation for an operation (F22, "a deprecation line", UNCONFIRMED, not written).
    isOperationDeprecationWritten: false,
    // Observed 2026-12-06 (task py-adopt): from patch 02 the Python writer refused the anchor
    // operation (generations.create and generations.video.create, both POST /generations/video),
    // "query and body parameters together". Task py-writer-gaps (2026-12-06) writes that shape, so
    // regenerations 1 to 6 built; the shared patch 07's scalar header X-Adoption-Trace stayed refused
    // ("a header parameter", F22, UNCONFIRMED: no pin shows one), and 7 to 10 built nothing. Since
    // task patch07 (2026-12-06) lumaai takes the Python variant of patch 07 (specPatchVariants above),
    // so all 10 build and patch 09 conflicts on the overlay's edited line (Generation.id, located
    // by the Python overlay's `after`), as on hypeman-ts.
    regenerationRefusal: null,
    conflictedRegenerations: [9],
    conflictVerdict: ConflictMeasurementVerdict.thin,
    // Observed 2026-12-06 with the checker venv: exactly check 2's 10 runtime vintage rows. Since
    // 2027-01-02 they are accepted (D109, D277, D279), so the pinned tree is adopted (expected, not measured).
    pinnedTreeRefusals: [],
    pinnedTreeAcceptedCounts: [
      [AcceptedDriftKind.streamOptions, 2],
      [AcceptedDriftKind.optionalArgument, 8],
    ],
    layoutNote:
      "constructed: G0 is stainlex's own build of the pinned spec and the pinned config's own bytes with --target python (D110: the workspace holds only this clone), at the manifest version 1.18.2; N0 is G0 plus the real lib/ directories (only their .keep files) and the synthetic Python overlay, then the pinned release files, tagged v1.18.2. Adopt and every regeneration read the same bytes, the regenerations with --target python",
  },
  {
    fixtureId: 'hypeman-go-0.21.0',
    // The spec and config that match the pin by MD5 (the Go parity proof's inputs).
    specPath: `${referenceCache}/hypeman-ebac6953-openapi.yml`,
    configPath: 'test/fixtures/config/real/kernel-hypeman-ebac6953/stainless.yml',
    pinnedTree: `${referenceCache}/hypeman-go-0.21.0-source`,
    target: 'go',
    productionRepo: 'kernel/hypeman-go',
    realCustomDirectories: ['lib'],
    overlayLanguage: 'go',
    // A Go module's source sits at the repository's root: every .go file.
    sourcePathPattern: /\.go$/u,
    // Its config also has a `typescript` target (kernel/hypeman-ts), which this workspace does not map.
    selectedTargets: ['go'],
    // User decision 2026-12-06 (M7 close triage B-6), extended to Go: lumaai's patch 07 variant.
    specPatchVariants: [
      {
        replacedFile: '07-add-optional-header.yml',
        variantFile: 'python/07-add-optional-query-flag.yml',
        reason:
          'The shared patch 07 adds a scalar header parameter, which no pinned Stainless Go SDK shows, so the Go writer refuses it ("header parameter X-Adoption-Trace", F23, 1 Unsupported/NotYetWritten); that refusal stays, owned by phase 3. By the user decision of 2026-12-06 (M7 close triage B-6), extended to Go, hypeman-go takes a comparable request-side addition in a shape a pin shows and the Go writer writes: an optional boolean query parameter, as BuildEventsParams.Follow in hypeman-go shows (build.go:311-314@8dd4897f).',
      },
    ],
    releaseFiles: ['.release-please-manifest.json', 'release-please-config.json', 'CHANGELOG.md'],
    expectedCustomPaths: ['README.md', 'lib/cp.go', 'lib/push.go', 'lib/adoption_greeting.go'],
    // Observed 2026-12-08 (task go-regens round 2, after the Go merge-vet fix 530de485): every vetted
    // pick raises Repo/MergeVetEnvironment, naming go's offline "missing go.sum entry for module
    // providing package" for these two (G0's go.sum lacks them). Before the fix it raised none.
    // Re-measured 2026-12-08 (task go-vet-next, 87354f02): lib/'s six "github.com/tidwall/gjson@
    // v1.18.0: missing go.sum entry for go.mod file" lines are set apart too, so next prints no error
    // of its own: it fails go vet only on the machine (the constructed N0 has no go.sum). Each pick
    // still lands as Repo/MergeVetAlreadyFailing, as on hypeman-ts, because a parent that fails only
    // on unresolved modules is "already failing" under the G2 rule (merge-chain.vetting.spec.ts).
    // Re-measured 2026-12-16 (task 1304, the Go writer writes go.sum; the spec reads the seeded module
    // cache): G0's go.sum resolves the SDK's own modules, so the vet reaches lib/'s imports, which the
    // constructed N0's go.mod (G0's) does not require: lib/cp.go's websocket, lib/push.go's
    // go-containerregistry.
    unresolvedPackages: ['github.com/gorilla/websocket', 'github.com/google/go-containerregistry'],
    checkerPythonMinor: null,
    // Observed 2026-12-08 (task go-regens round 2): patch 08 changes no .go file. The Go writer
    // writes no method doc from an operation's description (the SDK model carries none, as
    // GoServiceRenderer's notes say), as the TypeScript writer writes none.
    isOperationDescriptionWritten: false,
    // Observed 2026-12-08 (task go-regens round 2): patch 10 changed no .go file then. Since M18 task 1339
    // (183da501b) the Go writer writes a method's deprecation comment, so patch 10 changes health.go, the
    // anchor operation's file, which carries the overlay's operationFileLine edit, and merges cleanly
    // (observed 2026-12-24).
    isOperationDeprecationWritten: true,
    // Observed 2026-12-06 (task go-regens): from the shared patch 07 the Go writer refused the anchor
    // operation health.check, "header parameter X-Adoption-Trace" (F23), as lumaai's Python writer
    // did, and regenerations 7 to 10 built nothing. Since round 2 (2026-12-08) hypeman-go takes the
    // Go variant of patch 07 (specPatchVariants above), so all 10 build and patch 09 conflicts on the
    // overlay's edited line (the Image description in image.go), as on hypeman-ts and lumaai.
    regenerationRefusal: null,
    conflictedRegenerations: [9],
    conflictVerdict: ConflictMeasurementVerdict.thin,
    // Observed 2026-12-06: 45 are lib's public items (the pinned tree as G0 carries the custom lib/,
    // which T1 lacks); 2 are check 1's compile errors (missing go.sum entries for tidwall/gjson and
    // tidwall/sjson against the new SDK). 47 → 46 (task 1304, 2026-12-16): T1's go.sum resolves
    // gjson and sjson, so check 1's one compile error is lib/cp_test.go's websocket, which T1's go.mod
    // does not require.
    pinnedTreeRefusals: [{ code: 'Adoption/PublicSurfaceDrift', count: 46 }],
    pinnedTreeAcceptedCounts: [],
    layoutNote:
      "constructed: G0 is stainlex's own build of the pinned spec and config with --target go, at the manifest version 0.21.0 (written where the pinned release config puts it: internal/version.go and README.md, its extra-files); N0 is G0 plus the real lib/ and the synthetic Go overlay, then the pinned release files, tagged v0.21.0",
  },
];

/**
 * The adoption fixtures task 641 does not adopt, each with its reason and owner, so the report's table
 * covers every matrix row marked `adopt`.
 */
export const unadoptedFixtures: IUnadoptedFixture[] = [
  {
    fixtureId: 'onebusaway-python-1.31.0',
    reason: noReleaseStateReason,
    owner: releaseStateOwner,
  },
  {
    fixtureId: 'onebusaway-go-1.16.0',
    reason: noReleaseStateReason,
    owner: releaseStateOwner,
  },
  {
    fixtureId: 'isaacus-python-12b6674c',
    reason: isaacusReason,
    owner: phase3Owner,
  },
  {
    fixtureId: 'isaacus-typescript-3c85fd30',
    reason: isaacusReason,
    owner: phase3Owner,
  },
  {
    fixtureId: 'grid-js-sdk-f876a478',
    reason:
      'Refused (1 Config/NotYetHonoured, 1 Pagination/MissingProperty, 45 Unsupported/NotYetWritten); re-owned by D107.',
    owner: phase3Owner,
  },
];
