import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import { GoSurface } from '../../packages/targets/go/src/enums/go-surface.enum.js';
import { requireGoModuleCache } from '../../tools/seed-go-modules.mjs';
import {
  buildCliProject,
  cliBuildTimeoutMs,
  cliFixtures,
  stageCliProject,
} from '../e2e/m10-cli-support.js';
import { cliStructurePins } from './cli-structure-pins.js';
import { listCliFiles, readCliStructure, withoutHandWrittenCommands } from './cli-structure.js';
import { CliStructureArea } from './enums/cli-structure-area.enum.js';
import type { ICliStructure } from './interfaces/i-cli-structure.js';
import type { ICliStructurePin } from './interfaces/i-cli-structure-pin.js';
import { referenceCache, repositoryRoot } from './parity-run-support.js';

/**
 * Structural parity of the generated CLI with three Stainless-generated ones (F30; M10 task 828; appendix G): the
 * files, the global flags, GoReleaser's keys, the workflows and the scripts, by name. It reads the pins as data
 * from the reference cache (`pnpm reference:fetch`), and is skipped, by name, for a pin that is not fetched.
 */

/** The flags every CLI has before those of its own client options (appendix A.4). */
const sharedFlagCount = 7;

/** Reads one pin's structure. */
function readPin({ name }: ICliStructurePin): ICliStructure {
  const directory = resolvePinDirectory(name);
  return readCliStructure(
    directory,
    withoutHandWrittenCommands(directory, listCliFiles(directory)),
  );
}

/** Where a pin's files are fetched to. */
function resolvePinDirectory(name: string): string {
  return join(repositoryRoot, referenceCache, `${name}-source`);
}

/** The patterns of the files a pin holds; a file no pattern matches was never fetched, so it is not compared. */
function readPinnedPatterns(name: string): readonly RegExp[] {
  const reference = JSON.parse(
    readFileSync(join(repositoryRoot, 'test/reference', name, 'reference.json'), 'utf8'),
  ) as { readonly tests: { readonly include: readonly string[] } };
  return reference.tests.include.map((pattern) => new RegExp(pattern, 'u'));
}

/** The names of a list that another has not. */
const without = (names: readonly string[], others: readonly string[]): string[] =>
  names.filter((name) => !others.includes(name)).sort();

describe('the structure of the generated CLI (M10 task 828)', () => {
  const directory = join(repositoryRoot, 'test/parity/.tmp/m10-cli-structure');
  const cliDirectory = join(directory, 'out/cli');
  const isFetched = ({ name }: ICliStructurePin): boolean =>
    existsSync(join(resolvePinDirectory(name), '.goreleaser.yml'));

  beforeAll(async () => {
    if (!cliStructurePins.some(isFetched)) {
      return;
    }
    requireGoModuleCache(repositoryRoot);
    const [petstore] = cliFixtures.filter(({ name }) => name === 'petstore-v3');
    if (petstore === undefined) {
      throw new Error('there is no petstore-v3 fixture');
    }
    stageCliProject(
      {
        ...petstore,
        // What S's config turns on: a second environment, the Homebrew cask and Apple's notary.
        adaptConfig: (config): void => {
          petstore.adaptConfig(config);
          config.setIn(['environments', 'sandbox'], 'https://sandbox.petstore.example/api/v3');
          config.setIn(
            ['targets', 'cli'],
            config.createNode({
              production_repo: 'petstore/petstore-cli',
              publish: {
                macos: true,
                homebrew: {
                  tap_repo: 'petstore/homebrew-tools',
                  homepage: 'https://petstore.example',
                  description: 'The petstore command line.',
                },
              },
            }),
          );
        },
      },
      GoSurface.v2,
      directory,
    );
    const { outcome, result } = await buildCliProject(directory, ['--skip-tests']);
    expect(result.failedTargets, outcome.stderr).toEqual([]);
    expect(result.writtenTargets.map(({ target }) => target)).toEqual(['go', 'cli']);
  }, cliBuildTimeoutMs);

  it.for(cliStructurePins)(
    'matches the pins layout, flags and release keys: $letter ($name)',
    (pin, { skip }) => {
      skip(!isFetched(pin), `${pin.name} is not fetched: run pnpm reference:fetch ${pin.name}`);
      const theirs = readPin(pin);
      const patterns = readPinnedPatterns(pin.name);
      const ours = readCliStructure(
        cliDirectory,
        listCliFiles(cliDirectory).filter((path) => patterns.some((pattern) => pattern.test(path))),
      );
      const listExplained = (
        area: CliStructureArea,
        side: 'onlyInPin' | 'onlyInStainlex',
      ): string[] =>
        pin.differences
          .filter((difference) => difference.area === area)
          .flatMap((difference) => difference[side] ?? [])
          .sort();

      for (const area of [
        CliStructureArea.files,
        CliStructureArea.releaseKeys,
        CliStructureArea.scripts,
      ]) {
        // Equal, not contained: an entry that no longer holds is removed too.
        expect
          .soft(
            {
              onlyInPin: without(theirs[area], ours[area]),
              onlyInStainlex: without(ours[area], theirs[area]),
            },
            `${pin.letter}: ${area}`,
          )
          .toEqual({
            onlyInPin: listExplained(area, 'onlyInPin'),
            onlyInStainlex: listExplained(area, 'onlyInStainlex'),
          });
      }
      expect(ours.globalFlags.slice(0, sharedFlagCount)).toEqual(
        theirs.globalFlags.slice(0, sharedFlagCount),
      );
      // Then each API's own client options, and last the environment, in the CLI of an API that has several.
      expect(ours.globalFlags.slice(sharedFlagCount)).toEqual([
        'api-key',
        'petstore-auth-value',
        'environment',
      ]);
      if (theirs.globalFlags.includes('environment')) {
        expect(theirs.globalFlags.at(-1)).toBe('environment');
      }
      if (pin.letter === 'S') {
        // D207: S's workflows are the generated set. C and L also hold a release bot's and the hosted service's.
        expect(ours.workflows).toEqual(theirs.workflows);
      }
    },
  );
});
