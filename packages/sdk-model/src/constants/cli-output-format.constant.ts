import type { CliOutputFormatName } from '@stainlex/config';

import { CliOutputFormat } from '../enums/cli-output-format.enum.js';

/**
 * Each output format as `stainless.yml` spells it, mapped to the model's enum (F30). Typed by the
 * config's `CliOutputFormatName`, so a format `outputFormats` gains fails to compile until it is
 * mapped here.
 */
export const cliOutputFormatByName: Readonly<Record<CliOutputFormatName, CliOutputFormat>> = {
  auto: CliOutputFormat.auto,
  explore: CliOutputFormat.explore,
  json: CliOutputFormat.json,
  jsonl: CliOutputFormat.jsonl,
  pretty: CliOutputFormat.pretty,
  raw: CliOutputFormat.raw,
  yaml: CliOutputFormat.yaml,
};
