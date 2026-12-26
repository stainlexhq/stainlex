import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requirePythonWheelhouse } from '../../../../../tools/seed-python-wheelhouse.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import {
  execFileText,
  installPython,
  installTimeoutMs,
  repositoryRoot,
  writeFiles,
} from '../../test/python-process.js';
import { createTestPythonModule, createTestTypesServices } from './python-fixture.spec-support.js';
import { PythonGeneratedSourceService } from './python-generated-source.service.js';
import { PythonNamingService } from './python-naming.service.js';
import { PythonSourceReaderService } from './python-source-reader.service.js';
import { PythonTypeReaderService } from './python-type-reader.service.js';

/**
 * `Card` holds an inline object `status` and a declared model `Status`; the request body holds an
 * inline object `tier` and a declared model `Tier`, which has one form on both sides.
 */
const cardsSpec = `openapi: 3.0.3
info: { title: Cards, version: 1.0.0 }
paths:
  /cards:
    post:
      operationId: createCard
      requestBody:
        required: true
        content: { application/json: { schema: { $ref: '#/components/schemas/CardInput' } } }
      responses:
        '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/Card' } } } }
components:
  schemas:
    Status: { type: object, required: [code], properties: { code: { type: string } } }
    Tier: { type: string, enum: [gold, silver] }
    Card:
      type: object
      required: [account_status, past_statuses, status]
      properties:
        account_tier: { $ref: '#/components/schemas/Tier' }
        account_status: { $ref: '#/components/schemas/Status' }
        past_statuses: { type: array, items: { $ref: '#/components/schemas/Status' } }
        status: { type: object, required: [label], properties: { label: { type: string } } }
    CardInput:
      type: object
      properties:
        account_tier: { $ref: '#/components/schemas/Tier' }
        tier: { type: object, properties: { level: { type: integer } } }
`;

/** The config, which declares `CardInput` as no model, so its inline object is named `Tier`. */
const cardsConfig = `organization: { name: cards }
environments: { production: https://cards.invalid }
resources:
  cards:
    models: { card: Card, status: Status, tier: Tier }
    methods: { create: post /cards }
targets:
  python: { package_name: cards }
`;

/** What Python reads: each field's own type, by the class that declares it. */
const checkScript = [
  'import sys, typing',
  'sys.path.insert(0, "src")',
  'from cards.types import Card, Status, Tier, card, card_create_params',
  'parsed = Card.model_validate({"account_status": {"code": "a"}, "past_statuses": [{"code": "b"}], "status": {"label": "c"}})',
  'assert type(parsed.account_status) is Status, type(parsed.account_status)',
  'assert type(parsed.past_statuses[0]) is Status',
  'assert type(parsed.status) is card.Status and card.Status is not Status',
  'hints = typing.get_type_hints(card_create_params.CardCreateParams)',
  'assert hints["account_tier"] == Tier, hints',
  'assert hints["tier"] is card_create_params.Tier, hints',
  'print("names ok")',
].join('\n');

describe('a nested class named like a model its module imports (R-D)', () => {
  let root: string;
  let files: readonly IOutputFile[];
  let model: ISdkModel;

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-class-clash-'));
    writeFileSync(join(root, 'openapi.yml'), cardsSpec);
    writeFileSync(join(root, 'stainless.yml'), cardsConfig);
    model = await buildFixtureModel(root, ['python']);
    files = await createTestPythonModule().pythonWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
  }, installTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('imports the model under another name and keeps the nested class name', () => {
    const contentOf = (path: string): string =>
      files.find((file) => file.path === `src/cards/types/${path}`)?.content ?? '';
    const card = contentOf('card.py');
    const params = contentOf('card_create_params.py');

    expect(card).toContain('from .status import Status as StatusModel\n');
    expect(card).toContain('__all__ = ["Card", "Status"]');
    expect(card).toContain('class Status(BaseModel):');
    expect(card).toContain('    account_status: StatusModel\n');
    expect(card).toContain('    past_statuses: List[StatusModel]\n');
    expect(card).toContain('    status: Status\n');
    expect(params).toContain('from .tier import Tier as TierModel\n');
    expect(params).toContain('    account_tier: TierModel\n');
    expect(params).toContain('    tier: Tier\n');
  });

  it('reads the renamed import back as the model, for the declarations in the docs', () => {
    const { pythonLayoutService } = createTestTypesServices();
    const pythonNamingService = new PythonNamingService(new ModelNamingService());
    const source = new PythonGeneratedSourceService(
      { model, locations: [], files },
      new PythonSourceReaderService(new PythonTypeReaderService()).read(files),
      pythonLayoutService,
      pythonNamingService,
    );
    const cardPath = 'src/cards/types/card.py';

    expect(source.findDeclaration('StatusModel', cardPath)?.scope).toBe(
      'src/cards/types/status.py',
    );
    expect(source.findDeclaration('Status', cardPath)?.scope).toBe(cardPath);
  });

  it('gives each field its own type at run time', { timeout: installTimeoutMs }, async () => {
    requirePythonWheelhouse(repositoryRoot);
    const python = await installPython(root, 2);
    const directory = join(root, 'sdk');
    writeFiles(directory, files);
    writeFileSync(join(directory, 'check.py'), checkScript);

    const { stdout } = await execFileText(python, ['check.py'], { cwd: directory });

    expect(stdout.trim()).toBe('names ok');
  });
});
