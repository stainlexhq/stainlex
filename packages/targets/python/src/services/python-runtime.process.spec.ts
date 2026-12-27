import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type IStreamingHandlerModel, StreamingAction, StreamingMatch } from '@stainlex/sdk-model';
import { type IOutputFile } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requirePythonWheelhouse } from '../../../../../tools/seed-python-wheelhouse.mjs';
import { buildConformanceFixtureModel, buildFixtureModel } from '../../test/fixture-model.js';
import {
  execFileText,
  installPython,
  installTimeoutMs,
  repositoryRoot,
  runPytest,
  writeFiles,
} from '../../test/python-process.js';
import { createTestPythonModule, skeletonFixtureDirectory } from './python-fixture.spec-support.js';
import { RuntimeFilesService } from './runtime-files.service.js';
import { RuntimeTemplateService } from './runtime-template.service.js';
import { StreamingHandlerRenderService } from './streaming-handler-render.service.js';

/**
 * Builds one `on_event` handler.
 *
 * @param match - what it matches.
 * @param action - what it does.
 * @param fields - the fields its match and action use.
 * @returns the handler.
 */
function jsonLinesHandler(
  match: StreamingMatch,
  action: StreamingAction,
  fields: Partial<IStreamingHandlerModel>,
): IStreamingHandlerModel {
  return { match, action, eventTypes: [], dataStartsWith: null, errorProperty: null, ...fields };
}

const runtimeTestsDirectory = fileURLToPath(new URL('../../runtime/tests/', import.meta.url));

/** What the logs of the four targets show of a secret, which `test_logs.py` reads. */
const logSecretCasesPath = join(repositoryRoot, 'test/fixtures/log-secrets/cases.json');

/** The runtime's stand-in for the package name, which its tests import. */
const packageNamePlaceholder = /_stainlex_pkg/g;

/** What the runtime's tests write where the environment variable prefix goes. */
const environmentVariablePrefixPlaceholder = /STAINLEX_ENV_PREFIX/g;

/** The skeleton fixture's environment variable prefix, which its `_logs.py` is filled with. */
const skeletonEnvironmentVariablePrefix = 'ACME';

/** The skeleton fixture's `targets.python.package_name`. */
const skeletonPackageName = 'acme';

/** The skeleton fixture's client class name. */
const skeletonClientName = 'Acme';

/**
 * The `on_event` rules `test_streaming.py` configures the JSON Lines decoder with (F14 contract 6):
 * a line has no event name, so the `event_type` rule among them never applies.
 */
const jsonLinesHandlers: readonly IStreamingHandlerModel[] = [
  jsonLinesHandler(StreamingMatch.data, StreamingAction.done, { dataStartsWith: '[DONE]' }),
  jsonLinesHandler(StreamingMatch.data, StreamingAction.error, {
    dataStartsWith: '{"error"',
    errorProperty: 'error',
  }),
  jsonLinesHandler(StreamingMatch.data, StreamingAction.continue, { dataStartsWith: '#' }),
  jsonLinesHandler(StreamingMatch.data, StreamingAction.break, { dataStartsWith: '!stop' }),
  jsonLinesHandler(StreamingMatch.event, StreamingAction.break, { eventTypes: ['stop'] }),
  jsonLinesHandler(StreamingMatch.fallthrough, StreamingAction.yield, { errorProperty: 'warning' }),
];

/**
 * The stream runtime as `test_streaming.py` exercises it: `_streaming.py` filled with the
 * `streaming-handlers` conformance fixture's six `on_event` rules, `_response.py` with its JSON Lines
 * blocks kept, and the JSON Lines decoder. The skeleton itself writes no streaming method, so its own
 * output has the default loop and no decoder (pinned by the writer and template specs).
 *
 * @returns the files, at the skeleton package's paths, overlaid on its output.
 */
async function buildStreamRuntimeOverlay(): Promise<IOutputFile[]> {
  const { streamingHandlers } = await buildConformanceFixtureModel('streaming-handlers');
  const runtimeFilesService = new RuntimeFilesService();
  const runtimeTemplateService = new RuntimeTemplateService(new StreamingHandlerRenderService());
  const { slotted } = await runtimeFilesService.readTemplateFiles(
    skeletonPackageName,
    skeletonClientName,
  );
  return [
    ...runtimeTemplateService.fillTemplates(slotted, streamingHandlers, true, false),
    ...runtimeTemplateService.fillTemplates(
      await runtimeFilesService.readJsonLinesFiles(skeletonPackageName),
      jsonLinesHandlers,
      true,
      false,
    ),
  ];
}

/**
 * The runtime modules a caller may import first. Each is its own case: every import loads the whole
 * package and Pydantic in a cold interpreter, and eleven of them in one case outlast the timeout under load.
 */
const importedFirstModules = [
  '_files',
  '_qs',
  '_utils',
  '_utils._transform',
  '_compat',
  '_types',
  '_models',
  '_base_client',
  '_response',
  '_streaming',
  '_decoders.jsonl',
] as const;

const importCases = importedFirstModules.flatMap((module) =>
  ([2, 1] as const).map((pydanticMajor) => [module, pydanticMajor] as const),
);

describe('the Python runtime, tested offline with pytest (M5 tasks 405, 406 and 407)', () => {
  let root: string;
  let sdkDirectory: string;
  let pythons: Map<1 | 2, string>;

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    const model = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
    const files = await createTestPythonModule().pythonWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-runtime-'));
    sdkDirectory = join(root, 'sdk');
    writeFiles(sdkDirectory, files);
    writeFiles(sdkDirectory, await buildStreamRuntimeOverlay());
    writeFiles(
      sdkDirectory,
      readdirSync(runtimeTestsDirectory).map((name) => ({
        path: `tests/${name}`,
        content: readFileSync(join(runtimeTestsDirectory, name), 'utf8')
          .replace(packageNamePlaceholder, skeletonPackageName)
          .replace(environmentVariablePrefixPlaceholder, skeletonEnvironmentVariablePrefix),
      })),
    );
    writeFiles(sdkDirectory, [
      { path: 'tests/log-secrets.json', content: readFileSync(logSecretCasesPath, 'utf8') },
    ]);
    pythons = new Map([
      [2, await installPython(root, 2)],
      [1, await installPython(root, 1)],
    ]);
  }, installTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([2, 1] as const)(
    'passes under Pydantic v%i: the four array formats, nested brackets, path_template escaping, a float timeout, the retries and the headers',
    async (pydanticMajor) => {
      const python = pythons.get(pydanticMajor) ?? '';
      const { stdout: installedVersion } = await execFileText(python, [
        '-I',
        '-c',
        'import pydantic; print(pydantic.VERSION)',
      ]);
      const report = await runPytest(python, sdkDirectory);

      expect(installedVersion.startsWith(`${pydanticMajor}.`)).toBe(true);

      expect(report).toContain('test_qs.py::test_each_array_format[repeat-a=1&a=2] PASSED');
      expect(report).toContain('test_qs.py::test_each_array_format[comma-a=1,2] PASSED');
      expect(report).toContain('test_qs.py::test_each_array_format[brackets-a[]=1&a[]=2] PASSED');
      expect(report).toContain('test_qs.py::test_each_array_format[indices-a[0]=1&a[1]=2] PASSED');
      expect(report).toContain('test_qs.py::test_nested_mapping_uses_brackets_or_dots PASSED');
      expect(report).toContain(
        'test_utils.py::TestPathTemplate::test_path_values_are_percent_encoded PASSED',
      );
      expect(report).toContain(
        'test_timeout_annotations.py::test_every_timeout_argument_accepts_a_float_an_httpx_timeout_none_or_not_given PASSED',
      );
      for (const retriesTaken of [0, 1, 2, 3]) {
        expect(report).toContain(
          `test_retries.py::test_backoff_delay_stays_in_the_jitter_band[${retriesTaken}] PASSED`,
        );
      }
      expect(report).toContain(
        'test_retries.py::test_a_retry_after_above_sixty_seconds_falls_back_to_backoff PASSED',
      );
      expect(report).toContain('test_retries.py::test_two_retries_make_three_attempts PASSED');
      expect(report).toContain(
        'test_retries.py::test_two_retries_make_three_attempts_on_the_async_client PASSED',
      );
      expect(report).toContain('test_headers.py::test_the_six_platform_headers PASSED');
      for (const name of [
        'test_a_call_header_that_carries_a_credential_is_logged_as_stars',
        'test_a_query_key_is_logged_as_stars_in_the_clients_line_and_in_httpxs',
        'test_the_cookies_a_response_sets_are_logged_as_stars',
        'test_a_failed_calls_traceback_and_retry_line_hide_the_query_key',
        'test_a_field_that_holds_a_secret_is_logged_as_stars[client_secret]',
        'test_the_log_variable_turns_on_the_package_and_httpx_loggers[debug-10]',
        'test_the_log_variable_turns_on_the_package_and_httpx_loggers[info-20]',
        'test_any_other_value_leaves_the_loggers_alone',
      ]) {
        expect(report).toContain(`test_logs.py::${name} PASSED`);
      }
      expect(report).toContain(
        'test_retries.py::test_each_failed_attempt_is_logged_as_the_reference_logs_it PASSED',
      );
      expect(report).toContain(
        'test_retries.py::test_each_failed_attempt_is_logged_as_the_reference_logs_it_on_the_async_client PASSED',
      );
      expect(report).toContain(
        'test_headers.py::test_one_idempotency_key_is_reused_across_retries_of_a_non_get_call PASSED',
      );
      expect(report).toContain(
        'test_pages.py::test_an_async_paginator_is_awaitable_and_iterable PASSED',
      );
      expect(report).toContain(
        'test_pages.py::test_a_page_builds_its_items_as_the_item_model PASSED',
      );
      for (const name of [
        'test_unknown_fields_are_kept',
        'test_unknown_fields_are_kept_when_validated',
        'test_nested_values_are_built_without_validation',
        'test_a_discriminated_union_picks_the_variant_its_tag_names',
        'test_strict_validation_raises_the_response_validation_error',
      ]) {
        expect(report).toContain(`test_models.py::${name} PASSED`);
      }
      for (const name of [
        'test_yield_parses_message_events_and_events_with_no_name',
        'test_yield_raises_when_the_error_property_is_truthy',
        'test_done_stops_yielding_and_reads_the_body_to_its_end',
        'test_error_raises_an_api_error_carrying_the_event_data',
        'test_an_error_handler_with_an_error_property_carries_that_property',
        'test_break_stops_and_closes_without_reading_on',
        'test_continue_skips_the_event',
        'test_the_first_matching_handler_wins',
        'test_the_async_stream_applies_the_same_handlers',
        'test_a_json_lines_body_is_read_line_by_line_into_models',
        'test_a_json_lines_done_line_stops_and_reads_the_body_to_its_end',
        'test_a_json_lines_error_line_raises_an_api_error_after_the_lines_before_it',
        'test_a_json_lines_continue_line_is_skipped',
        'test_a_json_lines_break_line_stops_and_closes_without_reading_on',
        'test_a_json_lines_yield_raises_when_the_error_property_is_truthy',
        'test_the_async_json_lines_decoder_applies_the_same_handlers',
      ]) {
        expect(report).toContain(`test_streaming.py::${name} PASSED`);
      }
      expect(report).not.toMatch(/FAILED|ERROR/);
    },
  );

  it.each(importCases)(
    'imports %s first under Pydantic v%i, as a caller may: `_files` and `_utils` import each other',
    async (module, pydanticMajor) => {
      await expect(
        execFileText(
          pythons.get(pydanticMajor) ?? '',
          [
            '-I',
            '-c',
            `import sys; sys.path.insert(0, "src"); import ${skeletonPackageName}.${module}`,
          ],
          { cwd: sdkDirectory },
        ),
      ).resolves.toBeDefined();
    },
  );
});
