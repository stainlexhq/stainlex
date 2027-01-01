import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { RuntimeAdmissionClause } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import type { IVendorManifest } from '../../../../../tools/interfaces/vendor-manifest.interface.ts';
import { buildClientCoreSdkContext, buildFixtureModel } from '../../test/fixture-model.js';

import { GoRuntimeFilesService } from '../services/go-runtime-files.service.js';
import { GoSourceService } from '../services/go-source.service.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import { createGoModule } from '../go.module.js';
import { goRuntimeProvenance } from './go-runtime-provenance.constant.js';
import {
  goJsonLinesHandlersSlot,
  goJsonLinesRuntimePath,
  goSseHandlersSlot,
} from './go-streaming.constant.js';
import { goSurfaceTemplateSlots } from './go-surface-template-slots.constant.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

/** Every template slot, empty: the provenance is per file, whatever the slots hold. */
const emptySlots = new Map(
  [
    'client',
    'config-fields',
    'clone-fields',
    'client-options',
    'request-defaults',
    'retry-decision',
    'retry-wait',
    'retry-imports',
    'idempotency-header',
    'escape-html',
    'log-credentials',
    'security-schemes',
    'oauth-scopes',
    'default-request-timeout',
    goSseHandlersSlot,
    goJsonLinesHandlersSlot,
    ...goSurfaceTemplateSlots[GoSurface.v2].keys(),
  ].map((name) => [name, '']),
);

/**
 * One part of a citation: `<key> <path>[:<lines>]@<sha7>`, or a Go release's own file: its licence,
 * or a vendored `src/` file (task 447).
 */
const citationPartPattern =
  /^(?:[AHKLO] [\w./]+(?::[\d,-]+)?@[0-9a-f]{7}|Go \d+\.\d+\.\d+ (?:LICENSE|src\/[\w./]+))/;

/** The directory of the optional runtime files, which an SDK ships only when it needs them. */
const optionalDirectory = join(repositoryRoot, 'packages/targets/go/runtime/optional');

/** Every optional runtime file, by its path in the SDK, read from the directory so none is missed. */
const optionalPaths = readdirSync(optionalDirectory, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) =>
    relative(optionalDirectory, join(entry.parentPath, entry.name)).replace(/\\/g, '/'),
  )
  .sort();

/** The common files the two surfaces share, cited to both H and O. */
const sharedCommonPaths = [
  'aliases.go',
  'default_http_client.go',
  'internal/apiform/form.go',
  'internal/requestconfig/requestconfig.go',
  'internal/version.go',
  'internal/testutil/testutil.go',
  'option/middleware.go',
  'option/requestoption.go',
];

describe.each([GoSurface.v1, GoSurface.v2])(
  'the Go runtime provenance manifest, %s surface (review focus 5, M5 tasks 445 and 453)',
  (surface) => {
    let shippedPaths: string[];
    const entries = goRuntimeProvenance[surface];

    beforeAll(async () => {
      const context = await buildClientCoreSdkContext(repositoryRoot, surface);
      // The runtime layers' files, and the two common files `GoClientFileService` builds per SDK.
      shippedPaths = [
        ...new GoRuntimeFilesService(new GoSourceService())
          .listFiles(context, emptySlots)
          .map(({ path }) => path),
        ...new GoRuntimeFilesService(new GoSourceService())
          .listOptionalFiles(context, optionalPaths, emptySlots)
          .map(({ path }) => path),
        'aliases.go',
        'internal/version.go',
      ].sort();
    });

    it('has an entry for every runtime file the writer ships, and none for a file it does not', () => {
      expect(entries.map(({ path }) => path).sort()).toEqual(shippedPaths);
    });

    it('has one entry per file', () => {
      const entryPaths = entries.map(({ path }) => path);

      expect(new Set(entryPaths).size).toBe(entryPaths.length);
    });

    it('cites each file by a reference path and pinned SHA, in every `;`-separated part', () => {
      const uncited = entries.filter(({ citation }) =>
        citation.split('; ').some((part) => !citationPartPattern.test(part)),
      );

      expect(uncited).toEqual([]);
    });

    it('cites both H and O for every common file the two surfaces share', () => {
      const common = entries.filter(({ path }) => sharedCommonPaths.includes(path));

      expect(common.map(({ path }) => path)).toEqual(sharedCommonPaths);
      expect(
        common.filter(
          ({ citation }) => !citation.includes('@8dd4897') || !citation.includes('@f279718'),
        ),
      ).toEqual([]);
    });
  },
);

describe('the optional runtime files (M5c task 458-P, review N2)', () => {
  it('are all shipped by an SDK that needs each: OAuth2 client credentials, an idempotency header, per-endpoint security and a default request timeout (auth-oauth)', async () => {
    const fixture = join(repositoryRoot, 'packages/conformance/fixtures/auth-oauth');
    const directory = mkdtempSync(join(tmpdir(), 'stainlex-go-optional-'));
    try {
      copyFileSync(join(fixture, 'openapi.yml'), join(directory, 'openapi.yml'));
      writeFileSync(
        join(directory, 'stainless.yml'),
        readFileSync(join(fixture, 'stainless.yml'), 'utf8').replace(
          /targets:[\s\S]*$/,
          'targets:\n  go: { package_name: authco, edition: go.2027-01-01, options: { go_module_path_override: conformance.invalid/authco-go, enable_v2: true } }\n',
        ),
      );
      const model = await buildFixtureModel(directory, ['go']);
      const { yamlSourceService } = createSourcePositionsModule();
      const { modelNamingService } = createSdkModelModule(
        createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
        createConfigModule(yamlSourceService),
      );
      const files = await createGoModule(modelNamingService).goWriter.write(model, {
        generatorVersion: '0.0.0-test',
        sdkJson: null,
        dependencyReleases: new Map(),
      });
      const written = new Set(files.map(({ path }) => path));

      expect(optionalPaths.length).toBeGreaterThan(0);
      expect(
        optionalPaths.filter((path) => path !== goJsonLinesRuntimePath && !written.has(path)),
      ).toEqual([]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe('the v1 provenance (M5 task 453)', () => {
  it('cites O for every file of the v1 layer, as the v1 vintage reproduced', () => {
    // Both surfaces spread the same common entries, so the v1 layer's are the ones v2 lacks.
    const common = new Set(goRuntimeProvenance[GoSurface.v2]);
    const v1Layer = goRuntimeProvenance[GoSurface.v1].filter((entry) => !common.has(entry));

    expect(v1Layer).toHaveLength(14);
    expect(v1Layer.filter(({ citation }) => !citation.startsWith('O '))).toEqual([]);
  });

  it('admits field.go and internal/param under clause (a), K = O', () => {
    const entries = goRuntimeProvenance[GoSurface.v1].filter(({ path }) =>
      ['field.go', 'internal/param/field.go'].includes(path),
    );

    expect(entries.map(({ clause }) => clause)).toEqual([
      RuntimeAdmissionClause.a,
      RuntimeAdmissionClause.a,
    ]);
    expect(entries.every(({ citation }) => citation.includes('@4b86a0d'))).toBe(true);
  });
});

describe('the vendored encoding/json provenance (M5 task 447)', () => {
  it('cites Go 1.24.0 first for every file the vendor manifest records, and only those', () => {
    const manifest = JSON.parse(
      readFileSync(join(repositoryRoot, 'packages/targets/go/vendor-manifest.json'), 'utf8'),
    ) as IVendorManifest;
    const citedToGo = goRuntimeProvenance[GoSurface.v2]
      .filter(({ citation }) => citation.startsWith('Go 1.24.0 '))
      .map(({ path }) => path)
      .sort();

    expect(citedToGo).toEqual(
      manifest.files.map(({ path }) => `internal/encoding/json/${path}`).sort(),
    );
  });
});
