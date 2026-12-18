import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { Ajv, type Options } from 'ajv';
import standaloneCode from 'ajv/dist/standalone/index.js';
import { KeyPathService, type JsonValue } from '@stainlex/config';
import { SpecPointerService } from '@stainlex/openapi';
import { YamlSourceService } from '@stainlex/source-positions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IDocumentValidator } from '../interfaces/i-document-validator.js';
import type { IMonitorApiModel } from '../interfaces/i-monitor-api-model.js';
import type { IMonitorHttpExchange } from '../interfaces/i-monitor-http-exchange.js';
import type { IPrecompiledValidators } from '../interfaces/i-precompiled-validators.js';
import type { ISchemaValidatorSource } from '../ports/schema-validator-source.port.js';
import { monitorCheckFileSchema } from '../schemas/monitor-check-file.schema.js';
import { monitorEnvironmentsFileSchema } from '../schemas/monitor-environments-file.schema.js';
import { monitorSettingsFileSchema } from '../schemas/monitor-settings.schema.js';
import { monitorStateSchema } from '../schemas/monitor-state.schema.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';
import { CheckFileSchemaService } from './check-file-schema.service.js';
import { OpenApiSchemaTranslatorService } from './openapi-schema-translator.service.js';
import { buildCardsApiModel, cardsStepContext } from './operation-model.spec-support.js';
import { PrecompiledValidatorSource } from './precompiled.validator-source.js';
import { ResponseSchemaService } from './response-schema.service.js';
import { SchemaAssertionService } from './schema-assertion.service.js';

const getCard = { specPointer: '/paths/~1cards~1{card_id}/get' };
const directories: string[] = [];
const resolveFromHere = createRequire(import.meta.url);
let apiModel: IMonitorApiModel;
let documentModule: IPrecompiledValidators;
let getCardValidator: IDocumentValidator<JsonValue> | undefined;

/** The run-time options of the monitor's own file schemas, with standalone code on (spike 1002). */
const documentOptions: Options = {
  allErrors: true,
  allowUnionTypes: true,
  code: { source: true, esm: true },
};

/** The run-time options of a response schema, with standalone code on. */
const responseOptions: Options = {
  strict: false,
  allErrors: true,
  logger: false,
  code: { source: true, esm: true },
};

/**
 * Writes Ajv's standalone code as an ES module and imports it, the way a bundle's validator module is built: the
 * two `require` calls of Ajv's runtime helpers become static imports (spike 1002).
 */
async function importStandalone(
  ajv: Ajv,
  exports: Readonly<Record<string, string>>,
): Promise<unknown> {
  const helpers = ['ucs2length', 'equal'];
  let code = standaloneCode.default(ajv, exports);
  const imports = helpers.map((helper) => {
    const url = pathToFileURL(resolveFromHere.resolve(`ajv/dist/runtime/${helper}`)).href;
    code = code.replaceAll(`require("ajv/dist/runtime/${helper}")`, `runtime_${helper}`);
    return `import runtime_${helper} from ${JSON.stringify(url)};`;
  });
  const directory = mkdtempSync(join(tmpdir(), 'monitor-validators-'));
  directories.push(directory);
  const path = join(directory, 'validators.mjs');
  writeFileSync(path, `${imports.join('\n')}\n${code.replace('"use strict";', '')}`);
  const loaded: unknown = await import(pathToFileURL(path).href);
  return loaded;
}

/** Narrows an imported module to the validator exports it is expected to have. */
function isValidatorModule(value: unknown): value is IPrecompiledValidators {
  return (
    typeof value === 'object' &&
    value !== null &&
    'checkFile' in value &&
    typeof value.checkFile === 'function' &&
    'environmentsFile' in value &&
    typeof value.environmentsFile === 'function' &&
    'settingsFile' in value &&
    typeof value.settingsFile === 'function' &&
    'state' in value &&
    typeof value.state === 'function'
  );
}

/** Narrows an imported module of response validators, which must export `getCard`. */
function isResponseModule(value: unknown): value is IPrecompiledValidators['responses'] {
  return (
    typeof value === 'object' &&
    value !== null &&
    'getCard' in value &&
    typeof value.getCard === 'function'
  );
}

beforeAll(async () => {
  apiModel = await buildCardsApiModel();
  const documents = new Ajv(documentOptions);
  documents.addSchema(monitorCheckFileSchema, 'checkFile');
  documents.addSchema(monitorEnvironmentsFileSchema, 'environmentsFile');
  documents.addSchema(monitorSettingsFileSchema, 'settingsFile');
  documents.addSchema(monitorStateSchema, 'state');
  const loadedDocuments = await importStandalone(documents, {
    checkFile: 'checkFile',
    environmentsFile: 'environmentsFile',
    settingsFile: 'settingsFile',
    state: 'state',
  });
  const resolved = new ResponseSchemaService(new SpecPointerService()).resolve(
    apiModel,
    getCard,
    200,
  );
  const responses = new Ajv(responseOptions);
  if (resolved !== null) {
    responses.addSchema(new OpenApiSchemaTranslatorService().translate(resolved.schema), 'getCard');
  }
  const loadedResponses = await importStandalone(responses, { getCard: 'getCard' });
  if (!isValidatorModule(loadedDocuments) || !isResponseModule(loadedResponses)) {
    throw new Error('the standalone modules lack their exports');
  }
  documentModule = loadedDocuments;
  getCardValidator = loadedResponses.getCard;
});

afterAll(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

/** A bundle source holding the document validators and the given response validators. */
function precompiled(responses: IPrecompiledValidators['responses']): PrecompiledValidatorSource {
  return new PrecompiledValidatorSource({ ...documentModule, responses });
}

/** Validates a check file's text with a source. */
function validateCheckText(
  source: ISchemaValidatorSource,
  text: string,
): ReturnType<CheckFileSchemaService['validateCheck']> {
  const path = 'checks/a.monitor.yml';
  const positions = new YamlSourceService().parse(path, new TextEncoder().encode(text));
  return new CheckFileSchemaService(
    new CheckFileDiagnosticService(new KeyPathService()),
    source,
  ).validateCheck(path, positions);
}

/** A 200 exchange with a JSON body. */
function exchangeOf(body: string): IMonitorHttpExchange {
  return {
    status: 200,
    headers: {},
    body: new TextEncoder().encode(body),
    timeMs: 1,
    failure: null,
  };
}

describe('PrecompiledValidatorSource (F48, M16 task 1006)', () => {
  it('validates a check file the same with both sources', () => {
    const texts = [
      'name: a\nschedule: { every: 1m }\nsteps:\n  - call: cards.retrieve\n    assert:\n      - { matchesSchema: true }\n',
      'name: a\nschedule: { every: nope }\nslack: 3\nsteps:\n  - call: cards.retrieve\n    asert: []\n',
      'name: ""\nsteps: []\n',
    ];
    for (const text of texts) {
      expect(validateCheckText(precompiled({}), text)).toEqual(
        validateCheckText(new AjvCompilingValidatorSource(), text),
      );
    }
    expect(validateCheckText(precompiled({}), texts[1] ?? '').diagnostics.length).toBeGreaterThan(
      1,
    );
  });

  it('skips matchesSchema, never passes, when the schema was not pre-compiled', () => {
    const assertion = new SchemaAssertionService(
      new ResponseSchemaService(new SpecPointerService()),
    );
    const matching = exchangeOf('{"id":"c1","nickname":null}');
    const missing = assertion.evaluate(matching, getCard, {
      ...cardsStepContext(apiModel, {}),
      validatorSource: precompiled({}),
    });
    expect(missing.result.status).toBe(MonitorStepStatus.skipped);
    expect(missing.result.actual).toBe('the response schema was not pre-compiled at bundle time');
    const pointer = new ResponseSchemaService(new SpecPointerService()).resolve(
      apiModel,
      getCard,
      200,
    )?.pointer;
    if (pointer === undefined || getCardValidator === undefined) {
      throw new Error('getCard 200 has no pre-compiled schema');
    }
    const bundled = {
      ...cardsStepContext(apiModel, {}),
      validatorSource: precompiled({ [pointer]: getCardValidator }),
    };
    expect(assertion.evaluate(matching, getCard, bundled).result.status).toBe(
      MonitorStepStatus.passed,
    );
    expect(assertion.evaluate(exchangeOf('{"id":42}'), getCard, bundled).result.actual).toBe(
      'at /id: expected string, got 42',
    );
  });
});
