import {
  AdoptionCheckOutcome,
  AdoptionLayoutVariant,
  AdoptionRungOutcome,
  cliResultSchemaVersion,
  DriftClass,
  HostedServiceStatus,
} from '@stainlex/core';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { Ajv } from 'ajv';
import { describe, expect, it } from 'vitest';

import type { IAdoptJsonReport } from '../interfaces/i-adopt-json-report.js';
import { adoptResultSchema } from './adopt-result.schema.js';
import { resultSchema } from './result.schema.js';

/** A report from a run that reached every step. */
const fullReport: IAdoptJsonReport = {
  schemaVersion: cliResultSchemaVersion,
  layout: {
    variant: AdoptionLayoutVariant.plain,
    integratedBranch: 'next',
    stlcCrossCheckLine: null,
  },
  preconditions: [
    { number: 1, name: 'Stainless is frozen', outcome: AdoptionCheckOutcome.passed, detail: null },
  ],
  manualSteps: ['Check the App has lost write access.'],
  pinning: {
    isPinned: true,
    rungs: [{ rung: 2, outcome: AdoptionRungOutcome.pinned, detail: 'Both hashes match' }],
  },
  drift: {
    classes: [{ driftClass: DriftClass.cosmetic, fileCount: 1, hunkCount: 2 }],
    publicItems: [],
    acceptedItems: [],
    hasPublicDrift: false,
  },
  invariant: {
    isHeld: true,
    driftMismatchPaths: [],
    customCodeChangedPaths: [],
    exemptHunkCount: 0,
    absorbedHunkCount: 0,
  },
  releaseState: {
    version: '1.4.0',
    hasConfig: true,
    openPullRequests: [{ id: '7', title: 'release: 1.4.1', isStale: false }],
  },
  hostedServices: [
    {
      id: 'H12',
      name: 'Breaking-change detection',
      status: HostedServiceStatus.doneByAdopt,
      detail: 'x',
    },
  ],
  findings: [
    {
      code: 'Adoption/StaleReleasePr',
      severity: DiagnosticSeverity.warning,
      file: null,
      line: null,
      key: null,
      owner: null,
      message: 'm',
      fix: null,
    },
  ],
  result: { errorCount: 0, warningCount: 1, isFailing: false },
  push: {
    remoteUrl: 'https://example.invalid/o/r.git',
    pushedBranches: ['generated', 'stainlex/adopt'],
    pullRequest: { id: '3', url: 'https://example.invalid/o/r/pull/3' },
  },
  rollback: null,
};

/** A report from a run the layout step refused. */
const refusedReport: IAdoptJsonReport = {
  ...fullReport,
  layout: null,
  pinning: null,
  drift: null,
  invariant: null,
  releaseState: null,
  manualSteps: [],
  push: null,
};

/** A report from `--rollback` after the merge. */
const rolledBackReport: IAdoptJsonReport = {
  ...refusedReport,
  rollback: {
    generatedRevert: 'a'.repeat(40),
    integratedRevert: 'b'.repeat(40),
    closedPullRequest: null,
    revertPullRequest: { id: '4', url: null },
  },
};

describe('adoptResultSchema', () => {
  const validate = new Ajv({ allErrors: true }).compile(adoptResultSchema);

  it('accepts a full report and a refused one', () => {
    expect(validate(fullReport)).toBe(true);
    expect(validate(refusedReport)).toBe(true);
    expect(validate(rolledBackReport)).toBe(true);
  });

  it('refuses a report with an unknown key or a missing section', () => {
    expect(validate({ ...fullReport, extra: 1 })).toBe(false);
    const { drift: _drift, ...withoutDrift } = fullReport;
    expect(validate(withoutDrift)).toBe(false);
    const { push: _push, ...withoutPush } = fullReport;
    expect(validate(withoutPush)).toBe(false);
  });

  it('is one member of the published result schema', () => {
    const published = new Ajv({ allErrors: true, strict: false }).compile(resultSchema);
    expect(published(fullReport)).toBe(true);
  });
});
