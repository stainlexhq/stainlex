import type { ISurfaceFixture } from '../interfaces/i-surface-fixture.js';
import {
  checklistItemNames,
  pin,
  pinClientItems,
  pinPageBase,
  pinRequestArguments,
  pinResourceWrappers,
} from './python-surface-pins.spec-support.js';

/**
 * isaacus-python v0.16.0 (`I`, `@12b6674`) against `test/fixtures/config/real/isaacus-dev-openapi`,
 * written whole since task 475 wrote sub-resources: no resource is dropped. Since task 481 a run of
 * initialisms is split into its words (`IDNumber` in `id_number.py`, `QACreateParams` in
 * `qa_create_params.py`), so no module name differs. The pinned SDK is a Rye-vintage stock SDK
 * without `_utils/_path.py`, which A and O carry.
 */
export const isaacusSurface: ISurfaceFixture = {
  name: 'isaacus',
  referenceDirectory: 'isaacus-python-12b6674c',
  configPath: 'test/fixtures/config/real/isaacus-dev-openapi/stainless.yml',
  pythonTargetOverlay: null,
  configInsertions: [],
  isTrimmedConfig: false,
  packageName: 'isaacus',
  droppedResources: [],
  removedModules: [],
  staleModules: [],
  runtimeVintageModules: ['_utils/_path.py'],
  moduleNameGaps: [],
  customExceptionClasses: [],
  checklist: [
    ...pinClientItems({
      name: 'Isaacus',
      prefix: 'ISAACUS',
      classes: [44, 242, 588, 590],
      apiKey: [76, 274],
      wrappers: [130, 134, 328, 332],
      withOptions: [206, 404],
    }),
    {
      item: checklistItemNames.wrappers,
      lines: [
        ...pinResourceWrappers('embeddings', 'Embeddings', [29, 39, 122, 132]),
        ...pinResourceWrappers('rerankings', 'Rerankings', [29, 39, 140, 150]),
        ...pinResourceWrappers(
          'classifications/classifications',
          'Classifications',
          [25, 35, 50, 60],
        ),
        ...pinResourceWrappers('classifications/universal', 'Universal', [29, 39, 130, 140]),
        ...pinResourceWrappers('extractions/extractions', 'Extractions', [25, 35, 50, 60]),
        ...pinResourceWrappers('extractions/qa', 'QA', [29, 39, 129, 139]),
        ...pin('resources/classifications/classifications.py', [
          [21, 'def universal(self) -> UniversalResource:'],
          [46, 'def universal(self) -> AsyncUniversalResource:'],
          [74, 'def universal(self) -> UniversalResourceWithRawResponse:'],
          [101, 'def universal(self) -> AsyncUniversalResourceWithStreamingResponse:'],
        ]),
      ],
    },
    {
      item: checklistItemNames.requestArguments,
      lines: pinRequestArguments('resources/embeddings.py', 57),
    },
    { item: checklistItemNames.autoPaging, lines: pinPageBase(230, 254) },
  ],
};

/**
 * OneBusAway python-sdk v1.31.0 (`O`, `@b90fe1f`) against
 * `test/fixtures/config/real/OneBusAway-sdk-config`, written whole since task 478 wrote its
 * `api_key`, which `send_as_query_param` sends where its scheme already does: no resource is dropped.
 * O still carries four `search_for_*_retrieve_*` modules nothing imports, left from a config whose
 * method was `retrieve`: its `api.md` and resources show only `list`
 * (`O api.md:306,318`, `resources/search_for_route.py:44@b90fe1f`).
 */
export const oneBusAwaySurface: ISurfaceFixture = {
  name: 'onebusaway',
  referenceDirectory: 'onebusaway-python-1.31.0',
  configPath: 'test/fixtures/config/real/OneBusAway-sdk-config/stainless.yml',
  pythonTargetOverlay: null,
  configInsertions: [],
  isTrimmedConfig: false,
  packageName: 'onebusaway',
  droppedResources: [],
  removedModules: [],
  staleModules: [
    'types/search_for_route_retrieve_params.py',
    'types/search_for_route_retrieve_response.py',
    'types/search_for_stop_retrieve_params.py',
    'types/search_for_stop_retrieve_response.py',
  ],
  runtimeVintageModules: [],
  moduleNameGaps: [],
  customExceptionClasses: [],
  checklist: [
    ...pinClientItems({
      name: 'OnebusawaySDK',
      prefix: 'ONEBUSAWAY',
      classes: [114, 476, 1590, 1592],
      apiKey: [146, 508],
      wrappers: [353, 357, 715, 719],
      withOptions: [437, 799],
    }),
    {
      item: checklistItemNames.requestArguments,
      lines: pinRequestArguments('resources/agency.py', 49),
    },
    { item: checklistItemNames.autoPaging, lines: pinPageBase(230, 254) },
  ],
};

/**
 * anthropic-sdk-python v0.90.0 (`A`, `@40155da`) against the Anthropic-spec SDK: the pinned spec
 * `04225437…` with the derived config of `test/parity/anthropic-0.85.0/stainless.yml` and a
 * `targets.python` overlay, as task 427 builds it. Written whole since task 480 wrote its inline-object
 * aliases, union list params and objects with properties and a map: no resource is dropped. The
 * derived config is trimmed, so only the modules stainlex writes are compared, each with one of A's.
 * Three models it leaves inline are declared as A writes them, each labelled derived (controller
 * ruling on `anthropic_beta`, task 481). `ThinkingConfigParam` keeps the derived config's name, whose
 * twin is `thinking_config_param_param.py` where A writes `thinking_config_param.py`. A's four
 * customer exception classes are its own code (`A _exceptions.py:115-135@40155da`; topic 9).
 */
export const anthropicSurface: ISurfaceFixture = {
  name: 'anthropic',
  referenceDirectory: 'anthropic-sdk-python-0.90.0',
  configPath: 'test/parity/anthropic-0.85.0/stainless.yml',
  pythonTargetOverlay: '{ package_name: anthropic }',
  configInsertions: [
    {
      anchor: '      base64_image_source: Base64ImageSource',
      lines: [
        '      # derived (task 481), not from a public config: A types/message_tokens_count.py, api.md:86@40155da',
        '      message_tokens_count: CountMessageTokensResponse',
      ],
    },
    {
      anchor: '  beta:',
      lines: [
        '    models:',
        '      # derived (task 481), not from a public config: A types/anthropic_beta_param.py, api.md:253@40155da',
        '      anthropic_beta: AnthropicBeta',
      ],
    },
    {
      anchor: '      files:',
      lines: [
        '        models:',
        '          # derived (task 481), not from a public config: A types/beta/file_metadata.py, api.md:534@40155da',
        '          file_metadata: FileMetadataSchema',
      ],
    },
  ],
  isTrimmedConfig: true,
  packageName: 'anthropic',
  droppedResources: [],
  removedModules: [],
  staleModules: [],
  runtimeVintageModules: [],
  moduleNameGaps: [
    { pinned: 'types/thinking_config_param.py', written: 'types/thinking_config_param_param.py' },
  ],
  customExceptionClasses: [
    'RequestTooLargeError',
    'ServiceUnavailableError',
    'OverloadedError',
    'DeadlineExceededError',
  ],
  checklist: [
    ...pinClientItems({
      name: 'Anthropic',
      prefix: 'ANTHROPIC',
      classes: [53, 293, 657, 659],
      apiKey: [93, 333],
      wrappers: [143, 147, 383, 387],
      withOptions: [251, 491],
    }),
    {
      item: checklistItemNames.requestArguments,
      lines: pinRequestArguments('resources/models.py', 98),
    },
    {
      item: checklistItemNames.autoPaging,
      lines: [
        ...pinPageBase(235, 259),
        ...pin('pagination.py', [
          [13, 'class SyncPage(BaseSyncPage[_T], BasePage[_T], Generic[_T]):'],
        ]),
        ...pin('resources/models.py', [[102, ') -> SyncPage[ModelInfo]:']]),
      ],
    },
  ],
};

/** The three checklist SDKs, in the order the brief names them. */
/**
 * The honcho pin (`9be4f056`, Stainless-generated) from its fetched, hash-pinned config, with no
 * Python overlay since that config declares `targets.python`.
 */
export const honchoSurface: ISurfaceFixture = {
  ...anthropicSurface,
  name: 'honcho',
  referenceDirectory: 'honcho-python-core-9be4f056',
  configPath: 'test/reference/.cache/honcho-d0fe5dad-openapi.stainless.yml',
  pythonTargetOverlay: null,
  configInsertions: [],
  packageName: 'honcho_core',
};

export const surfaceFixtures: readonly ISurfaceFixture[] = [
  anthropicSurface,
  isaacusSurface,
  oneBusAwaySurface,
];

/**
 * The F22 reason of each refusal the full configs meet, keyed by the reason the writer gives (the
 * last `: ` segment of a refusal). The F22 surface page (`wiki/02-spec/f22-python-surface.md`)
 * carries each with its pinned evidence; a refusal with no entry fails the ledger. Empty since task
 * 480: no full config meets a refusal.
 */
export const refusalReasons: ReadonlyMap<string, string> = new Map<string, string>();
