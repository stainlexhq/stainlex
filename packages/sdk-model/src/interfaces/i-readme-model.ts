import type { IReadmeExampleTypeModel } from './i-readme-example-type-model.js';

/**
 * The README settings of one SDK: what the README writer reads besides the examples (F34).
 *
 * @remarks
 * The examples themselves are `ISdkModel.readmeExamples`, one per slot that fits the SDK. Nothing
 * here is rendered by the SDK model; the README writer decides how each setting shows.
 */
export interface IReadmeModel {
  /**
   * The TypeScript target's `readme_title` as written, or `null`; the writer builds the heading.
   * UNCONFIRMED: whether the config holds "Acme" or the full "Acme API Library".
   */
  title: string | null;
  /** The Python target's `readme_title` as written, or `null` (F34, H `README.md:1,6`). */
  pythonTitle: string | null;
  /** The Go target's `readme_title` as written, or `null`. UNCONFIRMED, read as Python's is. */
  goTitle: string | null;
  /** The TypeScript target's `screencast` URL, or `null` (F34). */
  screencastUrl: string | null;
  /** The variable the client has in examples: `client_settings.default_client_example_name`, `client` when unset. */
  clientVariableName: string;
  /** Whether the README carries the attribution line: `readme.include_stainless_attribution`, `true` when unset (M2-Q31). */
  includeAttribution: boolean;
  /** The `readme.example_types` entries that are set, in schema order. */
  exampleTypes: readonly IReadmeExampleTypeModel[];
}
