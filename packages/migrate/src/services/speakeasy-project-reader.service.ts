import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  type IJsonObject,
  isJsonArray,
  isJsonObject,
  isJsonValue,
  type JsonValue,
  toPosixPath,
} from '@stainlex/config';
import type { YamlSourceService } from '@stainlex/source-positions';

import {
  speakeasyGenFileName,
  speakeasyGenLockFileName,
  speakeasyWorkflowFileName,
} from '../constants/speakeasy-files.constant.js';
import { SpeakeasyFileUnreadableException } from '../exceptions/speakeasy-file-unreadable.exception.js';
import type { ISpeakeasyFileSource } from '../interfaces/i-speakeasy-file-source.js';
import type { ISpeakeasyGenFile } from '../interfaces/i-speakeasy-gen-file.js';
import type { ISpeakeasyGenLock } from '../interfaces/i-speakeasy-gen-lock.js';
import type { ISpeakeasyProject } from '../interfaces/i-speakeasy-project.js';
import type { ISpeakeasyWorkflow } from '../interfaces/i-speakeasy-workflow.js';
import type { ISpeakeasyWorkflowOverlay } from '../interfaces/i-speakeasy-workflow-overlay.js';
import type { ISpeakeasyWorkflowSource } from '../interfaces/i-speakeasy-workflow-source.js';
import type { ISpeakeasyWorkflowTarget } from '../interfaces/i-speakeasy-workflow-target.js';

/** The keys of a `targets.<name>` entry the importer maps itself; any other key is reported. */
const mappedTargetKeys: readonly string[] = ['target', 'source', 'output', 'publish'];

/**
 * Reads a Speakeasy project's files into typed shapes (M19 plan task 1519), for the Speakeasy
 * importer.
 *
 * @remarks
 * - Reads only: nothing is written, and `gen.lock` is read for two values and never copied.
 * - Shapes follow the pinned mistral files and Speakeasy's workflow and `gen.yaml` references. A key
 *   of the wrong type reads as absent, so the mapping reports what it could not use rather than
 *   stopping; only a file that is not a mapping at all stops the import.
 */
export class SpeakeasyProjectReaderService {
  /**
   * @param yamlSourceService - parses each file with its positions.
   */
  public constructor(private readonly yamlSourceService: YamlSourceService) {}

  /**
   * Reads the files under a project directory.
   *
   * @param projectDirectory - the directory that holds `.speakeasy/`.
   * @returns the workflow, the root `gen.yaml` and the lock, each `null` when absent.
   * @throws SpeakeasyFileUnreadableException when `workflow.yaml` or `gen.yaml` is not a mapping.
   */
  public read(projectDirectory: string): ISpeakeasyProject {
    return {
      workflow: this.readWorkflow(join(projectDirectory, speakeasyWorkflowFileName)),
      gen: this.readGen(join(projectDirectory, speakeasyGenFileName)),
      lock: this.readLock(join(projectDirectory, speakeasyGenLockFileName)),
    };
  }

  /**
   * Reads one `gen.yaml`.
   *
   * @param path - the file.
   * @returns the file, or `null` when it does not exist.
   * @throws SpeakeasyFileUnreadableException when it is not a mapping.
   */
  public readGen(path: string): ISpeakeasyGenFile | null {
    const file = this.parse(path);
    if (file === null) {
      return null;
    }
    return { file, root: this.requireMapping(file) };
  }

  /** `workflow.yaml`, or `null` when absent. */
  private readWorkflow(path: string): ISpeakeasyWorkflow | null {
    const file = this.parse(path);
    if (file === null) {
      return null;
    }
    const root = this.requireMapping(file);
    return {
      file,
      speakeasyVersion: typeof root.speakeasyVersion === 'string' ? root.speakeasyVersion : null,
      sources: this.toEntries(root.sources).map(([name, value]) => this.toSource(name, value)),
      targets: this.toEntries(root.targets).map(([name, value]) => this.toTarget(name, value)),
    };
  }

  /**
   * Reads one `gen.lock`.
   *
   * @param path - the file.
   * @returns its two values, or `null` when it does not exist or is not a mapping.
   */
  public readLock(path: string): ISpeakeasyGenLock | null {
    if (!existsSync(path)) {
      return null;
    }
    const management = this.parseManagementBlock(path, readFileSync(path, 'utf8'));
    return {
      releaseVersion: this.toText(management.releaseVersion),
      repoUrl: this.toText(management.repoURL),
    };
  }

  /**
   * The `management` mapping of a lock, parsed on its own: a lock lists every generated file (the
   * pinned mistral one runs to 18,000 lines), and indexing the positions of all of it would take
   * far longer than the two values are worth.
   */
  private parseManagementBlock(path: string, text: string): IJsonObject {
    const lines = text.split(/\r\n|\r|\n/);
    const start = lines.findIndex((line) => /^management:\s*$/.test(line));
    if (start === -1) {
      return {};
    }
    const length = lines.slice(start + 1).findIndex((line) => /^\S/.test(line));
    const block = lines.slice(start, length === -1 ? undefined : start + 1 + length);
    const { data } = this.yamlSourceService.parse(
      toPosixPath(path),
      new TextEncoder().encode(block.join('\n')),
    );
    return isJsonValue(data) && isJsonObject(data) && isJsonObject(data.management)
      ? data.management
      : {};
  }

  /** One `sources` entry. */
  private toSource(name: string, value: JsonValue): ISpeakeasyWorkflowSource {
    const entry = isJsonObject(value) ? value : {};
    const inputs = isJsonArray(entry.inputs) ? entry.inputs : [];
    const overlays = isJsonArray(entry.overlays) ? entry.overlays : [];
    return {
      name,
      inputLocations: inputs.flatMap((input) => {
        const location = isJsonObject(input) ? this.toText(input.location) : null;
        return location === null ? [] : [location];
      }),
      overlays: overlays.map((overlay, index): ISpeakeasyWorkflowOverlay => ({
        index,
        location: isJsonObject(overlay) ? this.toText(overlay.location) : null,
      })),
      transformations: (isJsonArray(entry.transformations) ? entry.transformations : []).filter(
        (transformation) => isJsonObject(transformation),
      ),
      hasRegistry: isJsonObject(entry.registry),
    };
  }

  /** One `targets` entry. */
  private toTarget(name: string, value: JsonValue): ISpeakeasyWorkflowTarget {
    const entry = isJsonObject(value) ? value : {};
    const publish = isJsonObject(entry.publish) ? entry.publish : {};
    return {
      name,
      kind: this.toText(entry.target) ?? name,
      source: this.toText(entry.source),
      output: this.toText(entry.output),
      publishRegistries: Object.keys(publish),
      otherKeys: Object.keys(entry).filter((key) => !mappedTargetKeys.includes(key)),
    };
  }

  /** The entries of a mapping, in file order; none for anything else. */
  private toEntries(value: JsonValue | undefined): ReadonlyArray<readonly [string, JsonValue]> {
    return isJsonObject(value) ? Object.entries(value) : [];
  }

  /** A string value, or `null`. */
  private toText(value: JsonValue | undefined): string | null {
    return typeof value === 'string' ? value : null;
  }

  /** Parses a file when it exists. */
  private parse(path: string): ISpeakeasyFileSource | null {
    if (!existsSync(path)) {
      return null;
    }
    const filePath = toPosixPath(path);
    return { filePath, parsed: this.yamlSourceService.parse(filePath, readFileSync(path)) };
  }

  /**
   * The file's data as a mapping.
   *
   * @throws SpeakeasyFileUnreadableException when it is not one.
   */
  private requireMapping(file: ISpeakeasyFileSource): IJsonObject {
    const { data } = file.parsed;
    if (!isJsonValue(data) || !isJsonObject(data)) {
      throw new SpeakeasyFileUnreadableException(file.filePath, 'it is not a YAML mapping');
    }
    return data;
  }
}
