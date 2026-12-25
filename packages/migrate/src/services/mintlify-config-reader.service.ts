import { readFileSync } from 'node:fs';

import {
  type IJsonObject,
  isJsonArray,
  isJsonObject,
  isJsonValue,
  type JsonValue,
} from '@stainlex/config';
import type { YamlSourceService } from '@stainlex/source-positions';

import type { IMintlifyProject } from '../interfaces/i-mintlify-project.js';

/** The `docs.json` keys the importer maps; every other top-level key is site content or look. */
const mappedKeys: readonly string[] = ['$schema', 'name', 'api'];
/** The `api` keys that only change Mintlify's pages. */
const docsOnlyApiSettings: readonly string[] = [
  'asyncapi',
  'mdx',
  'optional',
  'params',
  'playground',
  'url',
];

/**
 * Reads a Mintlify `docs.json` or `mint.json` into the few values an SDK config needs (M19 task
 * 1521).
 *
 * @remarks
 * The file is JSON, which the YAML parser reads, so a syntax error is a coded finding with a position
 * rather than a crash. `mint.json` is read as `docs.json`: the field renames between the two are
 * UNCONFIRMED, and only `name` and `api` are read from either.
 */
export class MintlifyConfigReaderService {
  /**
   * @param yamlSourceService - parses the file.
   */
  public constructor(private readonly yamlSourceService: YamlSourceService) {}

  /**
   * Reads the file.
   *
   * @param path - the `docs.json` or `mint.json`, absolute.
   * @returns the project's mapped values and the settings left for the docs track.
   */
  public read(path: string): IMintlifyProject {
    const { data } = this.yamlSourceService.parse(path, readFileSync(path));
    const root: IJsonObject = isJsonValue(data) && isJsonObject(data) ? data : {};
    const api = isJsonObject(root.api) ? root.api : null;
    return {
      name: typeof root.name === 'string' ? root.name : null,
      hasApiBlock: api !== null,
      declaresMintlifySchema:
        typeof root.$schema === 'string' && root.$schema.toLowerCase().includes('mintlify'),
      siteKeys: Object.keys(root).filter((key) => !mappedKeys.includes(key)),
      ...this.readApi(api ?? {}),
    };
  }

  /** The `api` block's spec sources, overlays, example languages and page-only settings. */
  private readApi(
    api: IJsonObject,
  ): Pick<
    IMintlifyProject,
    'docsOnlyApiKeys' | 'exampleLanguages' | 'overlaySources' | 'specSources'
  > {
    const { openapi } = api;
    const objectForm = isJsonObject(openapi) ? openapi : null;
    const examples = isJsonObject(api.examples) ? api.examples : {};
    return {
      specSources: this.listStrings(objectForm === null ? openapi : objectForm.source),
      overlaySources: this.listStrings(objectForm?.overlays),
      exampleLanguages: this.listStrings(examples.languages),
      docsOnlyApiKeys: [
        ...Object.keys(api).filter((key) => docsOnlyApiSettings.includes(key)),
        ...(objectForm?.directory === undefined ? [] : ['openapi.directory']),
      ],
    };
  }

  /** A string, or the strings of a list; anything else is none. */
  private listStrings(value: JsonValue | undefined): readonly string[] {
    const items = isJsonArray(value) ? value : [value];
    return items.filter((item): item is string => typeof item === 'string' && item !== '');
  }
}
