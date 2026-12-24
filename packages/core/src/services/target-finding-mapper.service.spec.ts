import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { TypeScriptWriter } from '@stainlex/target-typescript';
import { UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import { createAcmeBuildRequest } from './acme-model.spec-support.js';

/**
 * `TargetFindingMapperService.toTargetWarningDiagnostic` through the real composition root: a writer
 * finding keeps the severity it carries, and one that carries none is a Warning; and
 * `TargetBuildService.reportUnwritableShapes` raises a Note or Error finding beside a refused shape,
 * where it drops a Warning (task 417).
 */
describe('TargetFindingMapperService', () => {
  const core = createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('raises a writer finding at the severity it carries, else at Warning', async () => {
    vi.spyOn(TypeScriptWriter.prototype, 'inspect').mockReturnValue({
      shapes: [],
      warnings: [
        { code: 'Test/ValueOmitted', specPointer: null, description: 'a plain finding' },
        {
          code: 'Python/NameNotAllowed',
          severity: DiagnosticSeverity.note,
          specPointer: null,
          description: 'model None: the name is a Python keyword',
        },
      ],
    });

    const { diagnostics } = await core.lint(createAcmeBuildRequest());

    expect(
      diagnostics
        .filter(({ target }) => target === 'typescript')
        .map(({ code, severity, message }) => ({ code, severity, message })),
    ).toEqual([
      {
        code: 'Test/ValueOmitted',
        severity: 'warning',
        message: 'The typescript target: a plain finding.',
      },
      {
        code: 'Python/NameNotAllowed',
        severity: 'note',
        message: 'The typescript target: model None: the name is a Python keyword.',
      },
    ]);
  });

  it('locates a writer finding with no spec node at its config key, else at targets.<target> (task 466)', async () => {
    vi.spyOn(TypeScriptWriter.prototype, 'inspect').mockReturnValue({
      shapes: [],
      warnings: [
        {
          code: 'Test/ValueOmitted',
          specPointer: null,
          configKeyPath: 'readme.example_requests',
          description: 'at the key',
        },
        {
          code: 'Test/ValueOmitted',
          specPointer: null,
          configKeyPath: 'readme.no_such_key',
          description: 'at a key the config lacks',
        },
        { code: 'Test/ValueOmitted', specPointer: null, description: 'with no key' },
      ],
    });

    const { diagnostics } = await core.lint(createAcmeBuildRequest());
    const lines = diagnostics
      .filter(({ target }) => target === 'typescript')
      .map(({ location }) => location.config?.line);

    expect(lines).toEqual([14, 17, 17]);
  });

  it("puts a writer finding's owner in detail, never in its message (task 1312)", async () => {
    vi.spyOn(TypeScriptWriter.prototype, 'inspect').mockReturnValue({
      shapes: [],
      warnings: [
        {
          code: 'Test/ValueOmitted',
          specPointer: null,
          description: 'client: default header x-trace is not written yet',
          detail: 'Owner: F23 (M5).',
        },
      ],
    });

    const { diagnostics } = await core.lint(createAcmeBuildRequest());

    expect(
      diagnostics
        .filter(({ target }) => target === 'typescript')
        .map(({ message, detail }) => ({ message, detail })),
    ).toEqual([
      {
        message: 'The typescript target: client: default header x-trace is not written yet.',
        detail: 'Owner: F23 (M5).',
      },
    ]);
  });

  it('keeps owners and evidence out of the message', async () => {
    vi.spyOn(TypeScriptWriter.prototype, 'inspect').mockReturnValue({
      shapes: [
        {
          kind: UnwritableShapeKind.notYetWritten,
          specPointer: null,
          configKeyPath: null,
          owner: 'F23 (M5)',
          description:
            "method pets.list: a page v1 does not write (L's page, L:pagination.go:14-121@008aeaf)",
          subject: 'pets.list',
          userPhrase: 'this pagination scheme is not supported',
        },
        {
          kind: UnwritableShapeKind.notYetWritten,
          specPointer: null,
          configKeyPath: null,
          owner: 'phase 4, re-check on new evidence',
          description: 'method pets.retrieve: parameter petId: positional',
        },
        {
          kind: UnwritableShapeKind.notYetWritten,
          specPointer: null,
          configKeyPath: 'environments',
          owner: 'F22 (M5)',
          description: 'the client: server variables',
          userPhrase: 'environments with server variables are not supported',
        },
      ],
      warnings: [],
    });

    const { diagnostics } = await core.lint(createAcmeBuildRequest());

    expect(
      diagnostics
        .filter(({ code }) => code === 'Unsupported/NotYetWritten')
        .map(({ message, detail }) => ({ message, detail })),
    ).toEqual([
      {
        message:
          'The typescript SDK cannot be built yet: environments with server variables are not supported.',
        detail: 'Owner: F22 (M5). Reason: the client: server variables.',
      },
      {
        message:
          'The typescript SDK cannot include `pets.list` yet: this pagination scheme is not supported.',
        detail:
          "Owner: F23 (M5). Reason: method pets.list: a page v1 does not write (L's page, L:pagination.go:14-121@008aeaf).",
      },
      {
        message:
          'The typescript target cannot write method pets.retrieve: parameter petId: positional yet, so typescript is not built.',
        detail:
          'Owner: phase 4, re-check on new evidence. Reason: method pets.retrieve: parameter petId: positional.',
      },
    ]);
  });

  it('beside a refused shape, raises a writer finding that carries a Note or Error severity and drops a plain Warning', async () => {
    vi.spyOn(TypeScriptWriter.prototype, 'inspect').mockReturnValue({
      shapes: [
        {
          kind: UnwritableShapeKind.notYetWritten,
          specPointer: null,
          configKeyPath: null,
          owner: 'F22 (M5)',
          description: 'model None: a name that is a Python keyword',
        },
      ],
      warnings: [
        { code: 'Test/ValueOmitted', specPointer: null, description: 'a plain Warning' },
        {
          code: 'Python/NameNotAllowed',
          severity: DiagnosticSeverity.note,
          specPointer: null,
          description: 'model None: the name is a Python keyword',
        },
        {
          code: 'Python/RequestParamShadowsDefault',
          severity: DiagnosticSeverity.error,
          specPointer: null,
          description: 'method cards.list: parameter timeout shadows the request option timeout',
        },
      ],
    });

    const { diagnostics } = await core.lint(createAcmeBuildRequest());

    const findings = diagnostics
      .filter(({ target }) => target === 'typescript')
      .map(({ code, severity }) => ({ code, severity }))
      .sort((left, right) => left.code.localeCompare(right.code));
    expect(findings).toEqual([
      { code: 'Python/NameNotAllowed', severity: 'note' },
      { code: 'Python/RequestParamShadowsDefault', severity: 'error' },
      { code: 'Unsupported/NotYetWritten', severity: 'error' },
    ]);
  });
});
