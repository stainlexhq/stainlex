/**
 * One `targets.<name>` entry of `workflow.yaml` (reference as {@link ISpeakeasyWorkflowSource}).
 */
export interface ISpeakeasyWorkflowTarget {
  /** The target's key. */
  name: string;
  /** The `target` value: the language, such as `python`. */
  kind: string;
  /** The `source` value: the key of the source it generates from, or `null` when it names none. */
  source: string | null;
  /** The `output` value, the directory the SDK is written to, or `null` for the repository root. */
  output: string | null;
  /** The registries under `publish` (`pypi`, `npm`), in file order. */
  publishRegistries: readonly string[];
  /** The other keys of the entry (`codeSamples`, `testing`, and any unknown one), in file order. */
  otherKeys: readonly string[];
}
