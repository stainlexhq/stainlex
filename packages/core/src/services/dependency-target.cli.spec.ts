import { fileURLToPath } from 'node:url';

import { targetDependencies } from '@stainlex/config';
import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import { createCliModule } from '@stainlex/target-cli';
import { createGoModule } from '@stainlex/target-go';
import { GoSurface } from '@stainlex/target-go/naming';
import type { ITargetWriter } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../../targets/python/test/fixture-model.js';
import { buildCliWriteContext } from '../../../targets/cli/src/test-support/cli-write-context.spec-support.js';
import type { ITargetSkipOutcome } from '../interfaces/i-target-skip-outcome.js';
import { DependencyTargetService } from './dependency-target.service.js';
import { ShapeMemberService } from './shape-member.service.js';
import { SkippedMemberCascadeService } from './skipped-member-cascade.service.js';
import { SkippedReadmeExampleService } from './skipped-readme-example.service.js';
import { UnsupportedSkipService } from './unsupported-skip.service.js';

/** A fixture under `test/fixtures/`. */
const toFixturePath = (name: string): string =>
  fileURLToPath(new URL(`../../../../test/fixtures/${name}/`, import.meta.url));

/**
 * The CLI follows the Go SDK it wraps, with both real writers and the real `--skip-unsupported` (F30, M10
 * task 812; design §3.9, appendix §C.3).
 */
describe('the CLI beside a Go SDK that leaves methods out', () => {
  const { goWriter } = createGoModule(new ModelNamingService());
  const { cliWriter } = createCliModule(new ModelNamingService());
  const dependencyTargetService = new DependencyTargetService(targetDependencies);
  const shapeMemberService = new ShapeMemberService();
  const unsupportedSkipService = new UnsupportedSkipService(
    shapeMemberService,
    new SkippedMemberCascadeService(shapeMemberService),
    new SkippedReadmeExampleService(shapeMemberService),
  );

  /** Inspects a model under `--skip-unsupported`. */
  const skip = (writer: ITargetWriter, model: ISdkModel): ITargetSkipOutcome =>
    unsupportedSkipService.skipUnsupported(writer, model, writer.inspect(model));

  /** The CLI's outcome after the Go SDK's, as the build runs the two. */
  const skipAfterGo = (model: ISdkModel, goModel: ISdkModel): ITargetSkipOutcome =>
    skip(
      cliWriter,
      dependencyTargetService.cascadeExclusions('cli', model, [{ target: 'go', model: goModel }]),
    );

  /** Each command of a CLI, `<group> <name>`. */
  const listCommands = (model: ISdkModel): string[] =>
    buildCliWriteContext(model).tree.groups.flatMap((group) =>
      group.leaves.map(({ name }) => `${group.name} ${name}`),
    );

  it('leaves out the CLI command of a method the Go SDK skipped', async () => {
    const fixture = await buildFixtureModel(toFixturePath('cli-commands'), ['go', 'cli']);
    if (fixture.goTarget === null) {
      throw new Error('the fixture has no Go target');
    }
    // The v1 Go SDK refuses the streams, the file responses and a path parameter in the params.
    const model = { ...fixture, goTarget: { ...fixture.goTarget, enableV2: false } };
    const go = skip(goWriter, model);
    const cli = skipAfterGo(model, go.writtenModel);

    expect(buildCliWriteContext(model).namingContext.surface).toBe(GoSurface.v1);
    expect(go.inspection.shapes).toEqual([]);
    expect(go.skippedMembers.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['messages.create', 'v2_only.download']),
    );
    expect(listCommands(model)).toContain('messages create');
    expect(
      listCommands(cli.writtenModel).filter((name) => /^(?:messages|v2-only)/u.test(name)),
    ).toEqual([]);
    expect(listCommands(cli.writtenModel)).toContain('orders list');
    // The Go SDK's finding says why; the CLI adds none.
    expect(cli.skippedMembers).toEqual([]);
    expect(cli.inspection.warnings.filter(({ code }) => code !== 'CLI/DerivedName')).toEqual([]);
  });

  it('keeps the method in the Go SDK when only the CLI omits it', async () => {
    const fixture = await buildFixtureModel(toFixturePath('cli'), ['go', 'cli']);
    // `notes write` sends text/plain, which the Go SDK writes and no command sends.
    const model = {
      ...fixture,
      client: { ...fixture.client, methods: [] },
      resources: fixture.resources.filter(({ name }) => name === 'notes'),
      models: [],
    };
    const go = skip(goWriter, model);
    const cli = skipAfterGo(model, go.writtenModel);
    const files = await goWriter.write(go.writtenModel, {
      generatorVersion: '0.0.0-spec',
      sdkJson: null,
      dependencyReleases: new Map(),
    });

    expect(go.inspection.shapes).toEqual([]);
    expect(go.skippedMembers).toEqual([]);
    expect(cli.inspection.warnings).toContainEqual(
      expect.objectContaining({
        code: 'CLI/UnsupportedContentType',
        configKeyPath: 'resources.notes.methods.write',
      }),
    );
    expect(listCommands(cli.writtenModel)).not.toContain('notes write');
    expect(files.some(({ content }) => content.includes('(r *NoteService) Write('))).toBe(true);
  });
});
