import { fileURLToPath } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../../python/test/fixture-model.js';
import {
  buildCliWriteContext,
  withPetstoreCliModule,
} from '../test-support/cli-write-context.spec-support.js';
import { CliEntryPointService } from './cli-entry-point.service.js';

const petstoreDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/openapi/petstore-v3/', import.meta.url),
);
const service = new CliEntryPointService();
let model: ISdkModel;

beforeAll(async () => {
  model = withPetstoreCliModule(
    await buildFixtureModel(petstoreDirectory, ['go', 'cli'], 'openapi.json'),
  );
});

/** The petstore model with some of `targets.go` changed. */
function withGoTarget(changes: Partial<NonNullable<ISdkModel['goTarget']>>): ISdkModel {
  if (model.goTarget === null) {
    throw new Error('petstore-v3 has no targets.go');
  }
  return { ...model, goTarget: { ...model.goTarget, ...changes } };
}

describe('CliEntryPointService (M10 task 805)', () => {
  it('writes the petstore-v3 entry point', () => {
    const file = service.buildMainFile(buildCliWriteContext(model));

    expect(file.path).toBe('cmd/petstore/main.go');
    expect(file.content).toMatchSnapshot();
  });

  it('writes the petstore-v3 version, with the marker the release bumps', () => {
    const file = service.buildVersionFile(buildCliWriteContext(model));

    expect(file.path).toBe('pkg/cmd/version.go');
    expect(file.content).toMatchSnapshot();
  });

  it('writes the version its module path was resolved for (R42)', () => {
    const context = buildCliWriteContext(model);
    const released = { ...context, identity: { ...context.identity, version: '6.6.3' } };

    expect(service.buildVersionFile(released).content).toContain(
      'const Version = "6.6.3" // x-release-please-version\n',
    );
  });

  it('prints no address and no error but redacted', () => {
    const { content } = service.buildMainFile(buildCliWriteContext(model));

    expect(content).toContain('apiErr.Request.Method, cmd.RedactURL(apiErr.Request.URL), status');
    expect(content).toContain('cmd.ShowText(os.Stderr, cmd.RedactError(err))');
  });

  it('hands the runtime the error format in lower case', () => {
    expect(service.buildMainFile(buildCliWriteContext(model)).content).toContain(
      'strings.ToLower(app.String("format-error")),',
    );
  });

  it('reads an API error’s body as each Go surface gives it', () => {
    const v1 = service.buildMainFile(buildCliWriteContext(model)).content;
    const v2 = service.buildMainFile(
      buildCliWriteContext(withGoTarget({ enableV2: true })),
    ).content;

    expect(v1).toContain('body := apiErr.JSON.RawJSON()');
    expect(v2).toContain('body := apiErr.RawJSON()');
  });

  it('sorts its imports as gofmt does, wherever the module paths fall', () => {
    const context = buildCliWriteContext(model);
    const { content } = service.buildMainFile({
      ...context,
      identity: { ...context.identity, modulePath: 'go.petstore.example/cli' },
    });

    expect(content).toContain(
      '\t"github.com/urfave/cli/v3"\n\t"go.petstore.example/cli/pkg/cmd"\n)',
    );
  });

  it.each(['petstore', 'app', 'err', 'usage', 'cmd', 'error', 'type', 'sdk'])(
    'imports the SDK under one name of its own when its package is called %s',
    (packageName) => {
      const { content } = service.buildMainFile(
        buildCliWriteContext(withGoTarget({ packageName })),
      );

      expect(content).toContain('\tsdk "example.com/petstore-go"\n');
      expect(content).toContain('var apiErr *sdk.Error');
      expect(content.match(/\*(\w+)\.Error\b/gu)).toEqual(['*sdk.Error', '*sdk.Error']);
    },
  );
});
