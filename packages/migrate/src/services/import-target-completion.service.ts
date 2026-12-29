import {
  type IJsonObject,
  isJsonObject,
  isJsonValue,
  type JsonValue,
  stainlexConfigFileName,
  typescriptTarget,
} from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import type { YamlEditService, YamlSourceService } from '@stainlex/source-positions';

import { importDiagnosticCodes } from '../constants/import-diagnostic-codes.constant.js';
import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import type { ISdkNameRules } from '../interfaces/i-sdk-name-rules.js';
import { reportImportFinding, reportMissingValue } from './import-finding.js';

const completionReason =
  'stainlex writes this target only with the key set (F22 and F23 package names, F10 environments)';
/** The words after a repository or module name that say it is a Go SDK, not what it is called. */
const goNameSuffixes: ReadonlySet<string> = new Set(['go', 'golang', 'sdk']);
/** The version folder that ends a Go module path, such as `/v2`. */
const goMajorVersion = /\/v\d+$/;
/** The name of an SDK nothing names, and what a guess gets added when a target refuses it. */
const neutralName = 'sdk';
/** The targets whose client needs a first environment with a fixed URL. */
const targetsNeedingEnvironment: readonly string[] = ['go', 'python'];
/** The URL guessed for a spec that names no server: a host reserved for examples (RFC 2606). */
const exampleServerUrl = 'https://api.example.com';

/**
 * Settles what a config must hold before stainlex can write its targets, and nothing said: the source
 * of an import (M19 design §4.2, appendix 2), or the spec `init` guesses from (task 738). A guess is
 * noted, so neither passes and then fails `lint` on a key no finding named.
 *
 * @remarks
 * - {@link complete} runs for every source but Stainless, whose copy is lossless, after the config is
 *   merged, so a value any importer mapped is never touched. A value nobody can guess is an Error
 *   there, because the project has a real one.
 * - {@link completeGuess} runs for a new project, which has none, so it guesses every key a target
 *   needs and the config builds at once.
 * - A guess is `Import/Guessed` (Note): the Python import name from the distribution name, the Go
 *   package from the module path or repository, else from the organization.
 * - `Import/MissingValue` (Error): a Go module path and a server URL. Each is the user's decision, or a
 *   fact the source and the spec do not hold. A CLI with no Go SDK is `NewTargetSetupService`'s.
 */
export class ImportTargetCompletionService {
  /**
   * @param yamlSourceService - reads the planned config.
   * @param yamlEditService - writes the guessed keys into it.
   * @param sdkNameRules - which names the targets accept.
   */
  public constructor(
    private readonly yamlSourceService: YamlSourceService,
    private readonly yamlEditService: YamlEditService,
    private readonly sdkNameRules: ISdkNameRules,
  ) {}

  /**
   * Guesses `organization.name`, which every target names its client after, from the name a spec's
   * title or `--org` gives.
   *
   * @param name - the name.
   * @param collector - receives a Note when the name cannot be used as it is.
   * @returns the name, or, where a target could not declare a class of it (`123 Go!`, a reserved
   *   type), the name with `SDK` added, or `sdk` when it has no Latin letter or digit.
   */
  public guessOrganizationName(name: string, collector: DiagnosticCollector): string {
    const isWritable = (candidate: string): boolean =>
      this.sdkNameRules.isClientNameWritable(candidate);
    if (isWritable(name)) {
      return name;
    }
    const extended = [`${name} SDK`, `SDK ${name}`];
    const guess = (/[a-z0-9]/i.test(name) ? extended.find(isWritable) : undefined) ?? neutralName;
    reportImportFinding(collector, {
      code: importDiagnosticCodes.guessed,
      severity: DiagnosticSeverity.note,
      message: `organization.name is \`${guess}\`, a guess: no client class can be named after \`${name}\`.`,
      fix: `Check organization.name in ${stainlexConfigFileName}: the client class, the package and the environment variables are named after it.`,
      reason: 'Every target names its client class after organization.name (F9, F10)',
    });
    return guess;
  }

  /**
   * Completes an import's planned config.
   *
   * @param configText - the planned `stainlex.yml`.
   * @param collector - receives one finding per key guessed or missing.
   * @returns the text with the guessed keys set; the same text when there are none.
   */
  public complete(configText: string, collector: DiagnosticCollector): string {
    const config = this.readConfig(configText);
    const targets = this.readObject(config, 'targets');
    const guesses = [
      ...this.guessNames(config, collector),
      ...this.guessGoSurface(config, collector),
    ];
    this.checkGoModule(targets, collector);
    this.checkEnvironment(config, targets, collector);
    return this.writeGuesses(configText, guesses);
  }

  /**
   * Completes the config `init` guessed for a new project, so it lints and builds (task 738).
   *
   * @param configText - the guessed `stainlex.yml`.
   * @param collector - receives one Note per key guessed.
   * @returns the text with the guessed keys set; the same text when its targets need none.
   */
  public completeGuess(configText: string, collector: DiagnosticCollector): string {
    const config = this.readConfig(configText);
    return this.writeGuesses(configText, [
      ...this.guessTypescriptName(config, collector),
      ...this.guessNames(config, collector),
      ...this.guessGoModule(config, collector),
      ...this.guessGoSurface(config, collector),
      ...this.guessCliModule(config, collector),
      ...this.guessEnvironment(config, collector),
    ]);
  }

  /** The config's keys, empty when the text is not a mapping. */
  private readConfig(configText: string): IJsonObject {
    const { data } = this.yamlSourceService.parse(
      stainlexConfigFileName,
      new TextEncoder().encode(configText),
    );
    return isJsonValue(data) && isJsonObject(data) ? data : {};
  }

  /** The text with each guess set. */
  private writeGuesses(configText: string, guesses: readonly IConfigFragment[]): string {
    return guesses.length === 0
      ? configText
      : this.yamlEditService.setEachIn(
          configText,
          guesses.map(({ keyPath, value }) => ({ segments: keyPath, value })),
        );
  }

  /** The package names Python and Go need. */
  private guessNames(
    config: IJsonObject,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const targets = this.readObject(config, 'targets');
    const organization = this.readOrganization(config);
    return [
      ...this.guessPythonName(targets, organization, collector),
      ...this.guessGoName(targets, organization, collector),
    ];
  }

  /** `organization.name`, or a neutral name for a config that has none. */
  private readOrganization(config: IJsonObject): string {
    return this.readString(this.readObject(config, 'organization'), 'name') ?? neutralName;
  }

  /** `targets.typescript.package_name`, when the name the guess gave it is one npm refuses. */
  private guessTypescriptName(
    config: IJsonObject,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const typescript = this.readObject(this.readObject(config, 'targets'), typescriptTarget);
    const name = this.readString(typescript, 'package_name');
    return name === null || this.sdkNameRules.isPackageNameWritable(typescriptTarget, name)
      ? []
      : this.guess(
          ['targets', typescriptTarget, 'package_name'],
          `${name}-${neutralName}`,
          'the name npm installs',
          collector,
        );
  }

  /**
   * The Go module path of a new project. It is set as the override, not as `production_repo`, which
   * would name a repository `build --integrate` and a release then look for.
   */
  private guessGoModule(
    config: IJsonObject,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const { go } = this.readObject(config, 'targets');
    if (!isJsonObject(go) || this.readGoModule(go) !== null) {
      return [];
    }
    const name = this.toPackageName('go', this.readOrganization(config), '-');
    return this.guess(
      ['targets', 'go', 'options', 'go_module_path_override'],
      `github.com/${name}/${name}-go`,
      'the path Go code imports, so set it to your repository before you publish',
      collector,
    );
  }

  /**
   * The version of a new Go SDK: `enable_v2: true`. A Go target with no key gets version 1 (the config
   * reference's default, P9), but the two are not compatible, so an SDK that began on version 1 could
   * leave it only by breaking its users. An SDK imported from another generator is new too: nobody uses
   * it in this shape yet. A Stainless import never gets here, so its config keeps its version.
   */
  private guessGoSurface(
    config: IJsonObject,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const { go } = this.readObject(config, 'targets');
    return !isJsonObject(go) || this.readObject(go, 'options').enable_v2 !== undefined
      ? []
      : this.guess(
          ['targets', 'go', 'options', 'enable_v2'],
          true,
          'version 2 of the Go SDK, the current one, and a later change breaks the code that uses the SDK',
          collector,
        );
  }

  /**
   * The CLI's Go module path of a new project: the override, for the reason `guessGoModule` gives. A
   * guessed `production_repo` could name somebody else's repository.
   */
  private guessCliModule(
    config: IJsonObject,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const { cli } = this.readObject(config, 'targets');
    if (!isJsonObject(cli) || this.readGoModule(cli) !== null) {
      return [];
    }
    const name = this.toPackageName('go', this.readOrganization(config), '-');
    return this.guess(
      ['targets', 'cli', 'options', 'go_module_path_override'],
      `github.com/${name}/${name}-cli`,
      'the path `go install` gets the CLI by, so set it to your repository before you publish',
      collector,
    );
  }

  /** The first environment, for a client that cannot be created without one. */
  private guessEnvironment(
    config: IJsonObject,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const targets = this.readObject(config, 'targets');
    const isNeeded = targetsNeedingEnvironment.some((target) => targets[target] !== undefined);
    return !isNeeded || config.environments !== undefined
      ? []
      : this.guess(
          ['environments', 'production'],
          exampleServerUrl,
          'the URL the client calls, and the spec names no server, so set it to your API',
          collector,
        );
  }

  /** `targets.python.package_name`, the import name. */
  private guessPythonName(
    targets: IJsonObject,
    organization: string,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const python = targets.python;
    if (!isJsonObject(python) || this.readString(python, 'package_name') !== null) {
      return [];
    }
    const name = this.toPackageName(
      'python',
      this.readString(python, 'project_name') ?? organization,
      '_',
    );
    return this.guess(
      ['targets', 'python', 'package_name'],
      name,
      'the name Python code imports',
      collector,
    );
  }

  /** Drops what only says that a repository holds a Go SDK: `go-` before its name, `-go`, `-golang` and `-sdk` after it. */
  private dropGoAffixes(repositoryName: string): string {
    const words = repositoryName.replace(/^go-/, '').split('-');
    while (words.length > 1 && goNameSuffixes.has(words.at(-1) ?? '')) {
      words.pop();
    }
    return words.join('-');
  }

  /** `targets.go.package_name`, the name Go code uses. */
  private guessGoName(
    targets: IJsonObject,
    organization: string,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const go = targets.go;
    if (!isJsonObject(go) || this.readString(go, 'package_name') !== null) {
      return [];
    }
    const modulePath = this.readGoModule(go)?.replace(goMajorVersion, '');
    const lastPart = this.dropGoAffixes(modulePath?.split('/').at(-1) ?? '');
    const name = this.toPackageName('go', lastPart === '' ? organization : lastPart, '');
    return this.guess(
      ['targets', 'go', 'package_name'],
      name,
      'the package name Go code uses',
      collector,
    );
  }

  /** One guessed key, with its Note. */
  private guess(
    keyPath: readonly string[],
    value: string | boolean,
    meaning: string,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const key = keyPath.join('.');
    reportImportFinding(collector, {
      code: importDiagnosticCodes.guessed,
      severity: DiagnosticSeverity.note,
      message: `${key} is \`${String(value)}\`, a guess: nothing in the project names it.`,
      fix: `Check ${key} in ${stainlexConfigFileName}: it is ${meaning}.`,
      reason: completionReason,
    });
    return [{ keyPath, value }];
  }

  /** A Go SDK cannot be written without its module path. */
  private checkGoModule(targets: IJsonObject, collector: DiagnosticCollector): void {
    const { go } = targets;
    if (isJsonObject(go) && this.readGoModule(go) === null) {
      reportMissingValue(collector, {
        message: 'The Go target has no module path, and neither the source nor the spec names one',
        fix: `Set targets.go.production_repo (\`owner/repo\`) in ${stainlexConfigFileName}.`,
        reason: completionReason,
      });
    }
  }

  /** The first environment must be a URL a client can call; TypeScript can do without one at all. */
  private checkEnvironment(
    config: IJsonObject,
    targets: IJsonObject,
    collector: DiagnosticCollector,
  ): void {
    const needing = targetsNeedingEnvironment.filter((target) => targets[target] !== undefined);
    const [first] = Object.values(this.readObject(config, 'environments'));
    const isMissing = first === undefined && needing.length > 0;
    const isRelative = typeof first === 'string' && !first.includes('{') && !URL.canParse(first);
    if (isMissing || isRelative) {
      reportMissingValue(collector, {
        message: isMissing
          ? `environments is not set, because the spec names no server, and the ${needing.join(' and ')} client needs one`
          : `The first of environments is \`${first}\`, which is not an absolute URL`,
        fix: `Set environments in ${stainlexConfigFileName}, for example \`production: https://api.example.com\`.`,
        reason: completionReason,
      });
    }
  }

  /** The module path the keys of a Go or CLI target give, as its writer resolves it, or `null`. */
  private readGoModule(go: IJsonObject): string | null {
    return (
      this.readString(go, 'module_path') ??
      this.readString(this.readObject(go, 'options'), 'go_module_path_override') ??
      this.readString(go, 'production_repo')
    );
  }

  /**
   * A guessed package name the target accepts: the name as an identifier, with `sdk` added when the
   * target refuses it, such as a keyword or a library the SDK uses.
   *
   * @param target - the target.
   * @param name - what the package is named after.
   * @param separator - what joins its words. The check is of the words joined as an import has them.
   */
  private toPackageName(target: string, name: string, separator: string): string {
    const identifier = this.toIdentifier(name, separator);
    return this.sdkNameRules.isPackageNameWritable(target, identifier.replaceAll('-', ''))
      ? identifier
      : `${identifier}${separator}${neutralName}`;
  }

  /** A name as an identifier: lower case, every other character the separator, never starting with a digit. */
  private toIdentifier(name: string, separator: string): string {
    const identifier = name
      .replaceAll(/([a-z0-9])([A-Z])/g, `$1${separator}$2`)
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((part) => part !== '')
      .join(separator);
    if (identifier === '') {
      return neutralName;
    }
    return /^[a-z]/.test(identifier) ? identifier : `${neutralName}${separator}${identifier}`;
  }

  /** A nested mapping, empty when the key holds none. */
  private readObject(value: IJsonObject, key: string): IJsonObject {
    const child: JsonValue | undefined = value[key];
    return isJsonObject(child) ? child : {};
  }

  /** A string at a key, or `null`. */
  private readString(value: IJsonObject, key: string): string | null {
    const child = value[key];
    return typeof child === 'string' && child !== '' ? child : null;
  }
}
