import {
  type IJsonObject,
  isJsonObject,
  isJsonValue,
  type JsonValue,
  stainlexConfigFileName,
} from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import type { YamlEditService, YamlSourceService } from '@stainlex/source-positions';

import { importDiagnosticCodes } from '../constants/import-diagnostic-codes.constant.js';
import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import { reportImportFinding, reportMissingValue } from './import-finding.js';

const completionReason =
  'stainlex writes this target only with the key set (F22 and F23 package names, F35 CLI dependency, F10 environments)';
/** The parts of a repository or module name that say it is a Go SDK, not what it is called. */
const goNameAffixes = /^go-|(?:-go|-golang|-sdk)+$/g;
/** The version folder that ends a Go module path, such as `/v2`. */
const goMajorVersion = /\/v\d+$/;
/** The targets whose client needs a first environment with a fixed URL. */
const targetsNeedingEnvironment: readonly string[] = ['go', 'python'];

/**
 * Settles what an imported config must hold before stainlex can write its targets, and the source
 * never said (M19 design §4.2, appendix 2): a package name is guessed and noted, and a value nobody
 * can guess is an Error naming the key. So an import never passes and then fails `lint` on a key no
 * finding named.
 *
 * @remarks
 * - Run for every source but Stainless, whose copy is lossless, after the config is merged, so a value
 *   any importer mapped is never touched.
 * - A guess is `Import/Guessed` (Note): the Python import name from the distribution name, the Go
 *   package from the module path or repository, else from the organization.
 * - `Import/MissingValue` (Error): a Go module path, a Go target for the CLI, and a server URL. Each
 *   is the user's decision, or a fact the source and the spec do not hold.
 */
export class ImportTargetCompletionService {
  /**
   * @param yamlSourceService - reads the planned config.
   * @param yamlEditService - writes the guessed keys into it.
   */
  public constructor(
    private readonly yamlSourceService: YamlSourceService,
    private readonly yamlEditService: YamlEditService,
  ) {}

  /**
   * Completes a planned config.
   *
   * @param configText - the planned `stainlex.yml`.
   * @param collector - receives one finding per key guessed or missing.
   * @returns the text with the guessed keys set; the same text when there are none.
   */
  public complete(configText: string, collector: DiagnosticCollector): string {
    const { data } = this.yamlSourceService.parse(
      stainlexConfigFileName,
      new TextEncoder().encode(configText),
    );
    const config = isJsonValue(data) && isJsonObject(data) ? data : {};
    const targets = this.readObject(config, 'targets');
    const organization = this.readString(this.readObject(config, 'organization'), 'name') ?? 'sdk';
    const guesses = [
      ...this.guessPythonName(targets, organization, collector),
      ...this.guessGoName(targets, organization, collector),
    ];
    this.checkGoModule(targets, collector);
    this.checkCliDependency(targets, collector);
    this.checkEnvironment(config, targets, collector);
    return guesses.length === 0
      ? configText
      : this.yamlEditService.setEachIn(
          configText,
          guesses.map(({ keyPath, value }) => ({ segments: keyPath, value })),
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
    const name = this.toIdentifier(this.readString(python, 'project_name') ?? organization, '_');
    return this.guess('python', name, 'the name Python code imports', collector);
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
    const lastPart = modulePath?.split('/').at(-1)?.replaceAll(goNameAffixes, '') ?? '';
    const name = this.toIdentifier(lastPart === '' ? organization : lastPart, '');
    return this.guess('go', name, 'the package name Go code uses', collector);
  }

  /** One guessed package name, with its Note. */
  private guess(
    target: string,
    name: string,
    meaning: string,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const key = `targets.${target}.package_name`;
    reportImportFinding(collector, {
      code: importDiagnosticCodes.guessed,
      severity: DiagnosticSeverity.note,
      message: `${key} is \`${name}\`, a guess: the source does not name it.`,
      fix: `Check ${key} in ${stainlexConfigFileName}: it is ${meaning}.`,
      reason: completionReason,
    });
    return [{ keyPath: ['targets', target, 'package_name'], value: name }];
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

  /** The CLI is written over the Go SDK, so it needs that target. */
  private checkCliDependency(targets: IJsonObject, collector: DiagnosticCollector): void {
    if (targets.cli !== undefined && targets.go === undefined) {
      reportMissingValue(collector, {
        message:
          'targets.cli needs targets.go, because the stainlex CLI is written over the Go SDK, and the source has no Go SDK',
        fix: `Add targets.go with a package_name and a production_repo to ${stainlexConfigFileName}, or remove targets.cli.`,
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

  /** The module path a Go target's keys give, as the Go writer resolves it, or `null`. */
  private readGoModule(go: IJsonObject): string | null {
    return (
      this.readString(go, 'module_path') ??
      this.readString(this.readObject(go, 'options'), 'go_module_path_override') ??
      this.readString(go, 'production_repo')
    );
  }

  /** A name as an identifier: lower case, every other character the separator, never starting with a digit. */
  private toIdentifier(name: string, separator: string): string {
    const identifier = name
      .replaceAll(/([a-z0-9])([A-Z])/g, `$1${separator}$2`)
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((part) => part !== '')
      .join(separator);
    return /^[a-z]/.test(identifier) ? identifier : `sdk${separator}${identifier}`;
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
