import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createTestPythonModule } from './python-fixture.spec-support.js';
import { PythonTypeReaderService } from './python-type-reader.service.js';

/** `Card` and the request body hold inline objects named like names `typing` gives the module. */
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
    Card:
      type: object
      required: [list]
      properties:
        list: { type: array, items: { type: object, properties: { id: { type: string } } } }
        optional: { type: object, properties: { label: { type: string } } }
        tags: { type: array, items: { type: string } }
    CardInput:
      type: object
      properties:
        iterable: { type: array, items: { type: object, properties: { id: { type: string } } } }
`;

const cardsConfig = `organization: { name: cards }
environments: { production: https://cards.invalid }
resources:
  cards:
    models: { card: Card }
    methods: { create: post /cards }
targets:
  python: { package_name: cards }
`;

describe('a nested class named like a typing name its module imports (review M6)', () => {
  let root: string;
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-typing-clash-'));
    writeFileSync(join(root, 'openapi.yml'), cardsSpec);
    writeFileSync(join(root, 'stainless.yml'), cardsConfig);
    files = await createTestPythonModule().pythonWriter.write(
      await buildFixtureModel(root, ['python']),
      { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() },
    );
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('imports the typing name under another and keeps the nested class name', () => {
    const contentOf = (path: string): string =>
      files.find((file) => file.path === `src/cards/types/${path}`)?.content ?? '';
    const card = contentOf('card.py');
    const params = contentOf('card_create_params.py');

    expect(card).toContain('from typing import List as TypingList, Optional as TypingOptional\n');
    expect(card).toContain('class List(BaseModel):\n    id: TypingOptional[str] = None\n');
    expect(card).toContain('    list: TypingList[List]\n');
    expect(card).toContain('    optional: TypingOptional[Optional] = None\n');
    expect(card).toContain('    tags: TypingOptional[TypingList[str]] = None\n');
    expect(params).toContain('from typing import Iterable as TypingIterable\n');
    expect(params).toContain('    iterable: TypingIterable[Iterable]\n');
  });

  it('reads the renamed generic back as the one it is, for the declarations in the docs', () => {
    const reader = new PythonTypeReaderService();

    expect(reader.readType('TypingList[List]')).toMatchObject({
      name: 'List',
      kind: reader.readType('List[str]').kind,
      parts: [{ name: 'List' }],
    });
  });
});
