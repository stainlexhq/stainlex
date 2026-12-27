import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import {
  isSdkTargetWriter,
  type IToolchain,
  TargetWriterRegistryService,
} from '@stainlex/writer-kit';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createTargetModules } from '../target-build.wiring.js';
import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { IntegratedTreeCheckService } from './integrated-tree-check.service.js';

/** `go vet` of a few files, offline: well within a minute. */
const checkTimeoutMs = 120_000;

/** Whether `go` is on `PATH`; the real-checker cases below need it and are skipped without it. */
const isGoOnPath = spawnSync('go', ['version']).status === 0;

let model: ISdkModel;
let treeDirectory: string;

/**
 * Vets the tree with the real `go vet ./...` under the Go merge's pinned, offline environment.
 *
 * @returns the check's outcome.
 */
function vetTree(): ReturnType<IntegratedTreeCheckService['check']> {
  const toolchain: IToolchain = { resolve: () => 'go' };
  const { writers } = createTargetModules(new ModelNamingService());
  const runner = new CheckCommandRunnerService(
    new TargetWriterRegistryService(writers),
    new ChildProcessService(new EnvService(), checkTimeoutMs),
    toolchain,
    checkTimeoutMs,
  );
  return new IntegratedTreeCheckService(writers.filter(isSdkTargetWriter), runner, toolchain, {
    ensurePyright: () => Promise.reject(new Error('Go needs no pyright')),
  }).check(model, {
    target: 'go',
    treeDirectory,
  });
}

describe.skipIf(!isGoOnPath)('IntegratedTreeCheckService on the real go vet (G2)', () => {
  beforeAll(async () => {
    model = await buildAcmeSdkModel();
  });

  beforeEach(() => {
    treeDirectory = mkdtempSync(join(tmpdir(), 'stainlex-vet-go-spec-'));
    writeFileSync(join(treeDirectory, 'go.mod'), 'module example.com/sdk\n\ngo 1.22\n');
    mkdirSync(join(treeDirectory, 'lib', 'sub'), { recursive: true });
    writeFileSync(join(treeDirectory, 'lib', 'sub', 's.go'), 'package sub\n\nfunc S() {}\n');
  });

  afterEach(() => {
    rmSync(treeDirectory, { recursive: true, force: true });
  });

  it('sets a missing third-party module apart, and prints no follow-on error for its use', async () => {
    writeFileSync(
      join(treeDirectory, 'a.go'),
      'package sdk\n\nimport "github.com/tidwall/gjson"\n\nfunc F() string { return gjson.Get("", "").String() + missing() }\n',
    );

    const outcome = await vetTree();

    expect(outcome.isPassed).toBe(false);
    expect(outcome.errors).toEqual([]);
    expect(outcome.unresolvedModuleErrors).toEqual([
      'a.go: no required module provides package github.com/tidwall/gjson; to add it:',
    ]);
    expect(outcome.isUnresolvedImportCascading).toBe(false);
  });

  it("keeps a missing package of the tree's own module as an error", async () => {
    writeFileSync(
      join(treeDirectory, 'a.go'),
      'package sdk\n\nimport (\n\t"example.com/sdk/lib/gone"\n\t"example.com/sdk/lib/sub"\n)\n\nfunc F() { sub.S(); gone.G() }\n',
    );

    const outcome = await vetTree();

    expect(outcome.errors).toEqual([
      'a.go: no required module provides package example.com/sdk/lib/gone; to add it:',
    ]);
    expect(outcome.unresolvedModuleErrors).toEqual([]);
  });

  describe("with a required module whose go.mod hash go.sum lacks (hypeman-go's next, G2)", () => {
    const message =
      'github.com/tidwall/gjson@v1.18.0: missing go.sum entry for go.mod file; to add it:';

    beforeEach(() => {
      writeFileSync(
        join(treeDirectory, 'go.mod'),
        'module example.com/sdk\n\ngo 1.22\n\nrequire github.com/tidwall/gjson v1.18.0\n',
      );
    });

    it('sets the error apart where it stops at a third-party import', async () => {
      writeFileSync(
        join(treeDirectory, 'a.go'),
        'package sdk\n\nimport "github.com/gorilla/websocket"\n\nvar _ = websocket.Upgrader{}\n',
      );

      const outcome = await vetTree();

      expect(outcome.isPassed).toBe(false);
      expect(outcome.errors).toEqual([]);
      expect(outcome.unresolvedModuleErrors).toEqual([`a.go: ${message}`]);
    });

    it("keeps the error where it stops at a missing package of the tree's own module", async () => {
      writeFileSync(
        join(treeDirectory, 'a.go'),
        'package sdk\n\nimport "example.com/sdk/lib/gone"\n\nvar _ = gone.G\n',
      );

      const outcome = await vetTree();

      expect(outcome.errors).toEqual([`a.go: ${message}`]);
      expect(outcome.unresolvedModuleErrors).toEqual([]);
    });
  });
});
