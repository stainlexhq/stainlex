import { type GoNamingService, toGoStringLiteral } from '@stainlex/target-go/naming';
import type { IOutputFile } from '@stainlex/writer-kit';

import {
  listClientFlags,
  listSelectableEnvironments,
  toClientFlagType,
} from '../constants/cli-client-flag.constant.js';
import { toImportLines } from '../constants/cli-go-source.constant.js';
import type { ICliClientFlag } from '../interfaces/i-cli-client-flag.js';
import type { ICliWriteContext } from '../interfaces/i-cli-write-context.js';

/** How a flag's value becomes the text every option function of the Go SDK takes, by its flag type. */
const valueExpressions: ReadonlyMap<string, (flagName: string) => string> = new Map([
  ['Int64Flag', (flagName): string => `strconv.FormatInt(root.Int64(${flagName}), 10)`],
  [
    'Float64Flag',
    (flagName): string => `strconv.FormatFloat(root.Float64(${flagName}), 'f', -1, 64)`,
  ],
  ['BoolFlag', (flagName): string => `strconv.FormatBool(root.Bool(${flagName}))`],
]);

/**
 * Writes `pkg/cmd/clientoptions.go`: what the fixed `getDefaultRequestOptions` needs to know of the API's
 * client (F30, M10 task 799; design §3.7).
 *
 * @remarks
 * - The Go names are `clientName`, `sendsStainlessHeaders`, `clientFlagNames` and `listClientOptions`.
 * - Each option's flag is read from `listClientFlags`, the one list `cmd.go` declares the flags by.
 * - An empty text sets nothing, so an empty environment variable does not send an empty credential.
 */
export class CliClientOptionsService {
  /**
   * @param goNamingService - names the Go SDK's option functions.
   */
  constructor(private readonly goNamingService: GoNamingService) {}

  /**
   * Writes the file.
   *
   * @param context - what the CLI is written from.
   * @returns `pkg/cmd/clientoptions.go`.
   */
  buildFile(context: ICliWriteContext): IOutputFile {
    const { header, identity, model } = context;
    const optionLines = [
      ...this.buildEnvironmentLines(context),
      ...listClientFlags(model).flatMap((flag) => this.buildOptionLines(flag, context)),
    ];
    const lines = [
      'package cmd',
      '',
      'import (',
      ...(optionLines.some((line) => line.includes('strconv.')) ? ['\t"strconv"'] : []),
      '\t"strings"',
      '',
      ...toImportLines([
        { name: null, path: `${identity.sdkModulePath}/option` },
        { name: null, path: 'github.com/urfave/cli/v3' },
      ]),
      ')',
      '',
      '// clientName starts the User-Agent header of every request.',
      `const clientName = ${toGoStringLiteral(model.client.className)}`,
      '',
      '// sendsStainlessHeaders is whether each request names the command that made it, in X-Stainless headers.',
      `const sendsStainlessHeaders = ${String(!model.client.isStainlessHeadersOmitted)}`,
      '',
      ...this.buildFlagNameLines(context),
      '',
      '// listClientOptions returns the SDK options that the global flags, or their environment variables, set.',
      'func listClientOptions(root *cli.Command) []option.RequestOption {',
      '\tvar options []option.RequestOption',
      ...optionLines,
      '\treturn options',
      '}',
    ];
    return { path: 'pkg/cmd/clientoptions.go', content: `${header}${lines.join('\n')}\n` };
  }

  /**
   * What a user types for each option of the Go SDK, whose errors name its own functions: "set option.WithAPIKey"
   * means nothing in a shell (M10 task 825). A longer name comes first, as one may start with another.
   */
  private buildFlagNameLines({ model, namingContext }: ICliWriteContext): string[] {
    const names = listClientFlags(model).map(({ flagName, option }) => ({
      functionName: `option.${this.goNamingService.toOptionFunctionName(option, namingContext)}`,
      typedName:
        option.environmentVariable === null
          ? `--${flagName}`
          : `--${flagName} (or ${option.environmentVariable})`,
    }));
    names.sort((first, second) => second.functionName.length - first.functionName.length);
    return [
      "// clientFlagNames replaces the Go SDK's options in its errors with the flags that set them.",
      'var clientFlagNames = strings.NewReplacer(',
      ...names.map(
        ({ functionName, typedName }) =>
          `\t${toGoStringLiteral(functionName)}, ${toGoStringLiteral(typedName)},`,
      ),
      ')',
    ];
  }

  /** The option of the environment `--environment` names; nothing for a client with one environment. */
  private buildEnvironmentLines({ model, namingContext }: ICliWriteContext): string[] {
    const environments = listSelectableEnvironments(model);
    if (environments.length === 0) {
      return [];
    }
    return [
      '\tswitch root.String("environment") {',
      ...environments.flatMap((environment) => [
        `\tcase ${toGoStringLiteral(environment.name)}:`,
        `\t\toptions = append(options, option.${this.goNamingService.toEnvironmentFunctionName(environment, namingContext)}())`,
      ]),
      '\t}',
    ];
  }

  /** One client option, set when its flag has a value. */
  private buildOptionLines(
    { flagName, option }: ICliClientFlag,
    { namingContext }: ICliWriteContext,
  ): string[] {
    const functionName = this.goNamingService.toOptionFunctionName(option, namingContext);
    const flag = toGoStringLiteral(flagName);
    const toValue = valueExpressions.get(toClientFlagType(option));
    const [condition, value] =
      toValue === undefined
        ? [`value := root.String(${flag}); value != ""`, 'value']
        : [`root.IsSet(${flag})`, toValue(flag)];
    return [
      `\tif ${condition} {`,
      `\t\toptions = append(options, option.${functionName}(${value}))`,
      '\t}',
    ];
  }
}
