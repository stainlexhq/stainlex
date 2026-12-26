import {
  type IJsonObject,
  isJsonArray,
  isJsonObject,
  isJsonValue,
  type JsonValue,
} from '@stainlex/config';
import type { IParsedYaml } from '@stainlex/source-positions';

import { cliDistributionKey, unsupportedSpecKeys } from '../constants/fern-project.constant.js';
import type { IFernConfigJson } from '../interfaces/i-fern-config-json.js';
import type { IFernGenerator } from '../interfaces/i-fern-generator.js';
import type { IFernGeneratorsFile } from '../interfaces/i-fern-generators-file.js';
import type { IFernGeneratorsGroup } from '../interfaces/i-fern-generators-group.js';
import type { IFernGeneratorsSpec } from '../interfaces/i-fern-generators-spec.js';
import type { IFernGeneratorOutput } from '../interfaces/i-fern-generator-output.js';
import type { IFernReviewers } from '../interfaces/i-fern-reviewers.js';
import type { IFernSdkConfigFile } from '../interfaces/i-fern-sdk-config-file.js';
import type { IFernSdkConfigOutput } from '../interfaces/i-fern-sdk-config-output.js';
import type { IFernSdkConfigSpec } from '../interfaces/i-fern-sdk-config-spec.js';
import type { IFernSdkConfigTarget } from '../interfaces/i-fern-sdk-config-target.js';

const emptyObject: IJsonObject = {};

/**
 * Reads Fern's three config files into the typed shapes the importer maps from (M19 task 1517).
 *
 * @remarks
 * Fern files are the user's input, so a key of the wrong type is read as absent rather than
 * trusted: the importer then reports what it could not read, never a crash. Every field is typed
 * from Fern's reference, cited on the interfaces. Only the fields the importer maps are read; the
 * other keys are reported by name from the raw data.
 */
export class FernConfigFileReaderService {
  /**
   * Reads `fern.config.json`.
   *
   * @param text - the file's text.
   * @returns the organization and the pinned CLI version; both `null` when the file is not a JSON object.
   */
  public readConfigJson(text: string): IFernConfigJson {
    const data = this.parseJson(text);
    return { organization: this.text(data, 'organization'), version: this.text(data, 'version') };
  }

  /**
   * Reads `generators.yml`.
   *
   * @param parsed - the file, parsed with positions.
   * @returns the specs, groups and reviewers.
   */
  public readGeneratorsFile(parsed: IParsedYaml): IFernGeneratorsFile {
    const root = this.rootOf(parsed);
    const groups = this.object(root.groups);
    return {
      specs: this.list(this.object(root.api).specs).map((spec) => this.toGeneratorsSpec(spec)),
      groups: Object.keys(groups).map((name) => this.toGroup(name, groups[name], parsed)),
      reviewers: this.toReviewers(root.reviewers),
    };
  }

  /**
   * Reads `sdk-config.yml`.
   *
   * @param parsed - the file, parsed with positions.
   * @returns the specs, the default output and the targets.
   */
  public readSdkConfigFile(parsed: IParsedYaml): IFernSdkConfigFile {
    const root = this.rootOf(parsed);
    return {
      specs: this.list(this.object(root.source).specs).map((spec) => this.toSdkConfigSpec(spec)),
      output: root.output === undefined ? null : this.toSdkConfigOutput(root.output),
      targets: this.list(root.targets).flatMap((target, index) =>
        this.toSdkConfigTarget(target, parsed.positionOf(['targets', String(index)])?.line ?? 1),
      ),
    };
  }

  /** The document's top-level mapping; empty when the file is empty or not a mapping. */
  public rootOf(parsed: IParsedYaml): IJsonObject {
    return this.object(isJsonValue(parsed.data) ? parsed.data : null);
  }

  /** Parses JSON text; an empty object when it is not a JSON object. */
  private parseJson(text: string): IJsonObject {
    try {
      const data: unknown = JSON.parse(text);
      return isJsonValue(data) ? this.object(data) : emptyObject;
    } catch {
      return emptyObject;
    }
  }

  /** One `api.specs[]` entry. */
  private toGeneratorsSpec(value: JsonValue): IFernGeneratorsSpec {
    const spec = this.object(value);
    const { openapi } = spec;
    return {
      openapi: typeof openapi === 'string' ? openapi : null,
      isOpenapiRemote: isJsonObject(openapi),
      unsupportedKey: unsupportedSpecKeys.find((key) => Object.hasOwn(spec, key)) ?? null,
      overlays: this.texts(spec.overlays),
      overrides: this.texts(spec.overrides),
    };
  }

  /** One generator group with its generators. */
  private toGroup(
    name: string,
    value: JsonValue | undefined,
    parsed: IParsedYaml,
  ): IFernGeneratorsGroup {
    const generators = this.list(this.object(value).generators).flatMap((generator, index) => {
      const line = parsed.positionOf(['groups', name, 'generators', String(index)])?.line ?? 1;
      return this.toGenerator(generator, line);
    });
    return { name, generators };
  }

  /** One generator; none when it names no `name`. */
  private toGenerator(value: JsonValue, line: number): readonly IFernGenerator[] {
    const generator = this.object(value);
    const name = this.text(generator, 'name');
    if (name === null) {
      return [];
    }
    const github = this.object(generator.github);
    const output = this.object(generator.output);
    return [
      {
        name,
        version: this.text(generator, 'version'),
        config: this.object(generator.config),
        output: generator.output === undefined ? null : this.toOutput(output),
        githubRepository: this.text(github, 'repository'),
        githubMode: this.text(github, 'mode'),
        reviewers: this.toReviewers(github.reviewers),
        line,
      },
    ];
  }

  /** A generator's `output` block. */
  private toOutput(output: IJsonObject): IFernGeneratorOutput {
    return {
      location: this.text(output, 'location'),
      packageName: this.text(output, 'package-name'),
      path: this.text(output, 'path'),
    };
  }

  /** The user and team names of a `reviewers` block. */
  private toReviewers(value: JsonValue | undefined): IFernReviewers {
    const reviewers = this.object(value);
    const names = (entries: JsonValue | undefined): readonly string[] =>
      this.list(entries).flatMap((entry) => {
        const name = this.text(this.object(entry), 'name');
        return name === null ? [] : [name];
      });
    return { users: names(reviewers.users), teams: names(reviewers.teams) };
  }

  /** One `source.specs[]` entry. */
  private toSdkConfigSpec(value: JsonValue): IFernSdkConfigSpec {
    const spec = this.object(value);
    return {
      type: this.text(spec, 'type'),
      path: this.text(spec, 'path'),
      url: this.text(spec, 'url'),
      overlays: this.texts(spec.overlays),
      overrides: this.texts(spec.overrides),
    };
  }

  /** An `output` block of `sdk-config.yml`. */
  private toSdkConfigOutput(value: JsonValue): IFernSdkConfigOutput {
    const output = this.object(value);
    return {
      delivery: this.text(output, 'delivery'),
      path: this.text(output, 'path'),
      githubRepository: this.text(this.object(output.github), 'repository'),
      distribution: this.object(output[cliDistributionKey]),
    };
  }

  /** One `targets[]` entry; none when it names no `language`. */
  private toSdkConfigTarget(value: JsonValue, line: number): readonly IFernSdkConfigTarget[] {
    const target = this.object(value);
    const language = this.text(target, 'language');
    if (language === null) {
      return [];
    }
    return [
      {
        language,
        packageName: this.text(this.object(target.package), 'packageName'),
        package: this.object(target.package),
        generatorVersion: this.text(target, 'generatorVersion'),
        generation: this.object(target.generation),
        output: target.output === undefined ? null : this.toSdkConfigOutput(target.output),
        line,
      },
    ];
  }

  /** The value as an object; empty when it is not one. */
  private object(value: JsonValue | undefined): IJsonObject {
    return value !== undefined && isJsonObject(value) ? value : emptyObject;
  }

  /** The value as a list; empty when it is not one. */
  private list(value: JsonValue | undefined): readonly JsonValue[] {
    return value !== undefined && isJsonArray(value) ? value : [];
  }

  /** A string key's value, or `null` when the key is absent or not a non-empty string. */
  private text(object: IJsonObject, key: string): string | null {
    const value = object[key];
    return typeof value === 'string' && value !== '' ? value : null;
  }

  /** A string, or a list of strings, as a list of strings. */
  private texts(value: JsonValue | undefined): readonly string[] {
    const items = typeof value === 'string' ? [value] : this.list(value);
    return items.filter((item): item is string => typeof item === 'string' && item !== '');
  }
}
