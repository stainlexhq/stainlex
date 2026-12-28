import { existsSync, readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';

import { isJsonObject, isJsonValue, type ITargetEdition, toPosixPath } from '@stainlex/config';
import {
  type IParsedYaml,
  type ISourcePosition,
  type YamlSourceService,
  YamlSyntaxException,
} from '@stainlex/source-positions';
import type { Ajv, ErrorObject, ValidateFunction } from 'ajv';

import { fixtureConfigName, repositoryDirectory } from '../constants/conformance-paths.constant.js';
import {
  resolveNodePosition,
  toNodePointer,
} from '../constants/scenario-node-position.constant.js';
import { scenarioIdPattern } from '../constants/scenario-patterns.constant.js';
import { addSharedTargetExceptions } from '../constants/shared-target-exception.constant.js';
import { findTargetException } from '../constants/target-exception.constant.js';
import { ContractRow } from '../enums/contract-row.enum.js';
import { TargetExceptionKind } from '../enums/target-exception-kind.enum.js';
import { ScenarioInvalidException } from '../exceptions/scenario-invalid.exception.js';
import type { ILoadedScenario } from '../interfaces/i-loaded-scenario.js';
import type { IScenario } from '../interfaces/i-scenario.js';
import type { IScenarioExpectation } from '../interfaces/i-scenario-expectation.js';
import type { IScenarioFile } from '../interfaces/i-scenario-file.js';
import type { IScenarioSource } from '../interfaces/i-scenario-source.js';
import type { IScriptedRoute } from '../interfaces/i-scripted-route.js';
import type { ITargetVariantNames } from '../interfaces/i-target-variant-names.js';
import { scenarioSchema } from '../schemas/scenario.schema.js';
import type { ScenarioConsistencyService } from './scenario-consistency.service.js';
import type { TargetEntryConsistencyService } from './target-entry-consistency.service.js';

const scenarioExtension = '.yml';
/** Each contract row by its folder name, which is its value. */
const contractRowByFolder = new Map<string, ContractRow>(
  Object.values(ContractRow).map((row) => [row, row]),
);

/**
 * Reads every scenario under a scenarios root, and refuses the first that cannot be run as written.
 *
 * @remarks
 * Each refusal is a {@link ScenarioInvalidException} at `<path>:<line>:<column>`, the path relative
 * to the repository. In order, a file must:
 * 1. sit at `<row>/<id>.yml`, with `<row>` a {@link ContractRow} and `<id>` kebab-case;
 * 2. be one well-formed YAML document with no repeated key;
 * 3. match {@link scenarioSchema};
 * 4. agree with itself, by {@link ScenarioConsistencyService}: file arguments only at the top level
 *    of `args`, no file name used twice, every `hangAfterBytes` below its `size`, then its own
 *    expectation and each divergence's;
 * 5. name a fixture whose `stainless.yml` exists;
 * 6. have an id no earlier scenario has.
 *
 * Then every fixture passes the isolation audit (M5 task 401): a fixture with a `notWritten`
 * exception for a target and build variant has an exception holding there on every scenario, so a
 * refused build cannot take an unrelated scenario with it. Each scenario also carries the target
 * editions its fixture's `stainless.yml` writes, which divergence selection reads.
 *
 * The files are read in parallel and checked in path order, so the same tree always reports the same
 * first fault (P3).
 */
export class ScenarioLoaderService {
  private readonly validateScenario: ValidateFunction<IScenario>;

  /**
   * @param yamlSourceService - parses each file with the position of every node.
   * @param ajv - the package's Ajv instance; the schema is compiled once, here.
   * @param scenarioConsistencyService - the checks that span more than one node.
   * @param targetEntryConsistencyService - the checks on the divergences and target exceptions.
   */
  constructor(
    private readonly yamlSourceService: YamlSourceService,
    ajv: Ajv,
    private readonly scenarioConsistencyService: ScenarioConsistencyService,
    private readonly targetEntryConsistencyService: TargetEntryConsistencyService,
  ) {
    this.validateScenario = ajv.compile<IScenario>(scenarioSchema);
  }

  /**
   * Loads every file under `scenariosRoot`; each must be a scenario at `<row>/<id>.yml`.
   *
   * @param scenariosRoot - the directory holding one folder per contract row.
   * @param fixturesRoot - the directory holding one folder per fixture.
   * @param variantsByTarget - the build and run variant names each target's conformance driver builds
   *   and runs, which a `targetExceptions` entry's `buildVariant` and `runVariant` must name (M5
   *   tasks 402 and 425).
   * @returns the scenarios, sorted by their repository-relative POSIX path (P3).
   * @throws ScenarioInvalidException for the first file, in path order, that breaks a rule, for
   *   the second of two files with one id, or for the first scenario the isolation audit refuses.
   */
  async loadAll(
    scenariosRoot: string,
    fixturesRoot: string,
    variantsByTarget: ReadonlyMap<string, ITargetVariantNames>,
  ): Promise<ILoadedScenario[]> {
    const files = await this.readScenarioFiles(scenariosRoot);
    const editionsByFixture = new Map<string, ITargetEdition[]>();
    const loaded = files.map((file) =>
      this.loadOne(file, fixturesRoot, editionsByFixture, variantsByTarget),
    );
    this.assertUniqueIds(loaded);
    this.assertFixturesIsolated(loaded);
    return loaded;
  }

  /**
   * Reads every file under the root, in parallel, in plain code-unit order of its `/`-separated path
   * below the root (never locale order), which is also the repository-relative order (P3).
   *
   * @remarks
   * Every file is returned, whatever its name, so that one that is not `<row>/<id>.yml` is refused
   * rather than silently never run (P1).
   */
  private async readScenarioFiles(scenariosRoot: string): Promise<IScenarioFile[]> {
    const entries = await readdir(scenariosRoot, { recursive: true, withFileTypes: true });
    const relativePaths = entries
      .filter((entry) => entry.isFile())
      .map((entry) => toPosixPath(relative(scenariosRoot, join(entry.parentPath, entry.name))))
      .toSorted();
    return Promise.all(
      relativePaths.map(async (relativePath) => {
        const filePath = join(scenariosRoot, relativePath);
        return {
          segments: relativePath.split('/'),
          path: this.toRepositoryPath(filePath),
          rawBytes: await readFile(filePath),
        };
      }),
    );
  }

  /**
   * Places, parses, validates and cross-checks one file, and adds the exceptions no file writes out
   * (`addSharedTargetExceptions`) to those the file writes.
   *
   * @param file - the file as read.
   * @param fixturesRoot - the directory holding one folder per fixture.
   * @param editionsByFixture - the editions of each fixture read so far, so each is read once.
   * @param variantsByTarget - the build and run variant names each target's driver builds and runs.
   */
  private loadOne(
    file: IScenarioFile,
    fixturesRoot: string,
    editionsByFixture: Map<string, ITargetEdition[]>,
    variantsByTarget: ReadonlyMap<string, ITargetVariantNames>,
  ): ILoadedScenario {
    const { path, rawBytes } = file;
    const [rowFolder = '', fileName = '', ...deeper] = file.segments;
    const id = basename(fileName, scenarioExtension);
    const row = contractRowByFolder.get(rowFolder);
    const fileStart: ISourcePosition = { file: path, line: 1, column: 1 };
    if (deeper.length > 0 || !fileName.endsWith(scenarioExtension)) {
      throw new ScenarioInvalidException(fileStart, 'a scenario lives at <row>/<id>.yml');
    }
    if (row === undefined) {
      throw new ScenarioInvalidException(fileStart, `'${rowFolder}' is not a contract row`);
    }
    if (!scenarioIdPattern.test(id)) {
      throw new ScenarioInvalidException(fileStart, `'${id}' is not a kebab-case scenario id`);
    }
    const source = this.parse(path, rawBytes);
    const scenario = addSharedTargetExceptions(this.validate(source), id, row, variantsByTarget);
    this.assertConsistent(source, scenario, fixturesRoot, variantsByTarget);
    return {
      row,
      id,
      path,
      scenario,
      fixtureEditions: this.resolveFixtureEditions(
        fixturesRoot,
        scenario.fixture,
        editionsByFixture,
      ),
    };
  }

  /** A fixture's target editions, read once per fixture and kept in `editionsByFixture`. */
  private resolveFixtureEditions(
    fixturesRoot: string,
    fixture: string,
    editionsByFixture: Map<string, ITargetEdition[]>,
  ): ITargetEdition[] {
    const fixtureEditions =
      editionsByFixture.get(fixture) ?? this.readFixtureEditions(fixturesRoot, fixture);
    editionsByFixture.set(fixture, fixtureEditions);
    return fixtureEditions;
  }

  /**
   * The target editions a fixture's `stainless.yml` writes, at `targets.<target>.edition`, in the
   * file's order. A target with no `edition` string is left out, and divergence selection then uses
   * that target's oldest registered edition, as F3 resolves a missing one (ruling ON-53).
   */
  private readFixtureEditions(fixturesRoot: string, fixture: string): ITargetEdition[] {
    const configPath = join(fixturesRoot, fixture, fixtureConfigName);
    const { data } = this.yamlSourceService.parse(configPath, readFileSync(configPath));
    const targets = isJsonValue(data) && isJsonObject(data) ? data.targets : undefined;
    if (!isJsonObject(targets)) {
      return [];
    }
    return Object.entries(targets).flatMap(([target, targetConfig]) => {
      const edition = isJsonObject(targetConfig) ? targetConfig.edition : undefined;
      return typeof edition === 'string' ? [{ target, edition }] : [];
    });
  }

  /**
   * The isolation audit (M5 tasks 401 and 425, design §3.0.4): for each `notWritten` exception, every
   * scenario of its fixture has an exception (either kind) for its target that holds for its build
   * variant, or for every variant when it names none, and for every run variant (a `notWritten`
   * exception names none, since a refused build fails every run variant).
   *
   * @throws ScenarioInvalidException at the first scenario, in path order, without one, naming the
   *   fixture, the target and the build variant.
   */
  private assertFixturesIsolated(loaded: readonly ILoadedScenario[]): void {
    for (const { scenario } of loaded) {
      const refusals = scenario.targetExceptions.filter(
        ({ kind }) => kind === TargetExceptionKind.notWritten,
      );
      for (const { target, buildVariant } of refusals) {
        const unexcepted = loaded.find(
          (other) =>
            other.scenario.fixture === scenario.fixture &&
            findTargetException(other.scenario, target, buildVariant, undefined) === undefined,
        );
        if (unexcepted !== undefined) {
          throw new ScenarioInvalidException(
            { file: unexcepted.path, line: 1, column: 1 },
            `the fixture '${scenario.fixture}' is notWritten for '${target}'${this.describeBuildVariant(buildVariant)}, so every scenario on it needs an exception for that target, and this one has none${this.describeRunVariantGap(unexcepted, target, buildVariant)}`,
          );
        }
      }
    }
  }

  /** ` under build variant 'v1'` for a build variant, else nothing. */
  private describeBuildVariant(buildVariant: string | undefined): string {
    return buildVariant === undefined ? '' : ` under build variant '${buildVariant}'`;
  }

  /**
   * ` that holds for every run variant` when the scenario's only exceptions for the target under the
   * build variant each name one run variant, else nothing.
   */
  private describeRunVariantGap(
    other: ILoadedScenario,
    target: string,
    buildVariant: string | undefined,
  ): string {
    const isRunVariantScoped = other.scenario.targetExceptions.some(
      (exception) =>
        exception.target === target &&
        exception.runVariant !== undefined &&
        (exception.buildVariant === undefined || exception.buildVariant === buildVariant),
    );
    return isRunVariantScoped ? ' that holds for every run variant' : '';
  }

  /**
   * The cross-checks after the schema: the file arguments, the `binary` answers, the target entries
   * and their build variants, every expectation against the calls, then the fixture.
   */
  private assertConsistent(
    source: IScenarioSource,
    scenario: IScenario,
    fixturesRoot: string,
    variantsByTarget: ReadonlyMap<string, ITargetVariantNames>,
  ): void {
    const { calls } = scenario;
    this.scenarioConsistencyService.assertFileArguments(source, calls);
    this.assertRoutes(source, scenario.routes, ['routes']);
    this.targetEntryConsistencyService.assertTargetEntriesSelectable(
      source,
      scenario,
      variantsByTarget,
    );
    this.scenarioConsistencyService.assertExpectation(source, calls, scenario.expect, ['expect']);
    this.assertLogsCaptured(source, scenario, scenario.expect, ['expect']);
    scenario.divergences.forEach((divergence, divergenceIndex) => {
      const divergenceSegments = ['divergences', String(divergenceIndex)];
      const expectSegments = [...divergenceSegments, 'expect'];
      this.assertRoutes(source, divergence.routes ?? [], [...divergenceSegments, 'routes']);
      this.assertLogsCaptured(source, scenario, divergence.expect, expectSegments);
      this.scenarioConsistencyService.assertExpectation(
        source,
        calls,
        divergence.expect,
        expectSegments,
      );
    });
    if (!existsSync(join(fixturesRoot, scenario.fixture, fixtureConfigName))) {
      this.refuse(
        source,
        ['fixture'],
        `the fixture '${scenario.fixture}' has no fixtures/${scenario.fixture}/${fixtureConfigName}`,
      );
    }
  }

  /** The route checks, on the scenario's routes or a divergence's. */
  private assertRoutes(
    source: IScenarioSource,
    routes: readonly IScriptedRoute[],
    routesSegments: readonly string[],
  ): void {
    this.scenarioConsistencyService.assertBinaryResponses(source, routes, routesSegments);
    this.scenarioConsistencyService.assertWebSocketRoutes(source, routes, routesSegments);
  }

  /**
   * Refuses an expectation's `logs` when the client does not set `captureLogs`: the driver then
   * records no line, so an `absent` text would pass without anything being checked (M2a task 34).
   */
  private assertLogsCaptured(
    source: IScenarioSource,
    scenario: IScenario,
    expectation: IScenarioExpectation,
    segments: readonly string[],
  ): void {
    if (expectation.logs !== undefined && scenario.client.captureLogs !== true) {
      const logsSegments = [...segments, 'logs'];
      this.refuse(
        source,
        logsSegments,
        `${toNodePointer(logsSegments)} needs client.captureLogs: true`,
      );
    }
  }

  /** Parses the file, refusing a syntax error or a repeated key at its own position. */
  private parse(path: string, rawBytes: Uint8Array): IScenarioSource {
    let parsed: IParsedYaml;
    try {
      parsed = this.yamlSourceService.parse(path, rawBytes);
    } catch (error) {
      if (error instanceof YamlSyntaxException) {
        throw new ScenarioInvalidException(error.position, error.reason);
      }
      throw error;
    }
    const [repeated] = parsed.duplicateKeys;
    if (repeated !== undefined) {
      throw new ScenarioInvalidException(
        repeated.position,
        `the key ${toNodePointer(repeated.segments)} is repeated`,
      );
    }
    return { path, parsed };
  }

  /**
   * Checks the data against the schema, refusing the first violation at its node, and gives
   * `targetExceptions` its default `[]`.
   */
  private validate(source: IScenarioSource): IScenario {
    const { data } = source.parsed;
    if (this.validateScenario(data)) {
      // The schema leaves `targetExceptions` optional, so the guard's type claims more than the file.
      return Object.hasOwn(data, 'targetExceptions') ? data : { ...data, targetExceptions: [] };
    }
    const [firstError] = this.validateScenario.errors ?? [];
    if (firstError === undefined) {
      return this.refuse(source, [], '/ is not a scenario');
    }
    const segments = firstError.instancePath
      .split('/')
      .slice(1)
      .map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
    if (firstError.propertyName !== undefined) {
      const keySegments = [...segments, firstError.propertyName];
      return this.refuse(source, keySegments, `${toNodePointer(keySegments)} must be lower case`);
    }
    const unknownKey: unknown = firstError.params.additionalProperty;
    if (typeof unknownKey === 'string') {
      const keySegments = [...segments, unknownKey];
      return this.refuse(source, keySegments, `${toNodePointer(keySegments)} is not a known key`);
    }
    return this.refuse(source, segments, this.describe(firstError));
  }

  /** One schema violation as `<instance path> <what is wrong>`. */
  private describe(error: ErrorObject): string {
    const reason = error.keyword === 'false schema' ? 'is not allowed here' : error.message;
    return `${error.instancePath === '' ? '/' : error.instancePath} ${reason ?? 'is not valid'}`;
  }

  /** Refuses a second scenario with an id already taken, naming the earlier one. */
  private assertUniqueIds(loaded: readonly ILoadedScenario[]): void {
    const pathById = new Map<string, string>();
    for (const { id, path } of loaded) {
      const earlierPath = pathById.get(id);
      if (earlierPath !== undefined) {
        throw new ScenarioInvalidException(
          { file: path, line: 1, column: 1 },
          `the id '${id}' is also ${earlierPath}`,
        );
      }
      pathById.set(id, path);
    }
  }

  /** Throws at the node `segments` names, or its nearest present ancestor. */
  private refuse(source: IScenarioSource, segments: readonly string[], reason: string): never {
    throw new ScenarioInvalidException(resolveNodePosition(source, segments), reason);
  }

  /** An operating-system path as the repository-relative POSIX path every message names. */
  private toRepositoryPath(filePath: string): string {
    return toPosixPath(relative(repositoryDirectory, filePath));
  }
}
