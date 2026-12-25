/**
 * The output formats a CLI command can print (F30): the values of `targets.cli.default_*_format` and
 * of a method's `cli.format`, spelled as `outputFormats` in `@stainlex/config` spells them.
 */
export enum CliOutputFormat {
  /** The CLI picks a format for the terminal it prints to. */
  auto = 'auto',
  /** An interactive explorer of the response. */
  explore = 'explore',
  /** JSON. */
  json = 'json',
  /** JSON Lines: one JSON value per line. */
  jsonl = 'jsonl',
  /** Human-readable, coloured output. */
  pretty = 'pretty',
  /** The response body as received. */
  raw = 'raw',
  /** YAML. */
  yaml = 'yaml',
}
