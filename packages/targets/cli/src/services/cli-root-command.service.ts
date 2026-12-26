import { CliOutputFormat } from '@stainlex/sdk-model';
import { listCredentialNames, toGoStringLiteral } from '@stainlex/target-go/naming';
import type { IOutputFile } from '@stainlex/writer-kit';

import {
  listClientFlags,
  listSelectableEnvironments,
  toClientFlagType,
} from '../constants/cli-client-flag.constant.js';
import { commandHelperLines } from '../constants/cli-command-helper.constant.js';
import { toMarkedUsage } from '../constants/cli-deprecation.constant.js';
import { toFlagHelpText, toHelpText } from '../constants/cli-help-text.constant.js';
import { alignFields, toImportLines } from '../constants/cli-go-source.constant.js';
import {
  completionCommandLines,
  formatValidatorLines,
  manpageCommandLines,
  redactionLines,
  toCredentialLines,
  toManpageFunctionLines,
} from '../constants/cli-root-command.constant.js';
import type { ICliClientFlag } from '../interfaces/i-cli-client-flag.js';
import type { ICliCommandGroup } from '../interfaces/i-cli-command-group.js';
import type { ICliWriteContext } from '../interfaces/i-cli-write-context.js';

/**
 * Writes `pkg/cmd/cmd.go`: the root command, its global flags, every command group, and the hidden
 * commands that write the completion scripts and the man page (F30, M10 task 804; design §3.7, §3.8,
 * appendix A.4 to A.8).
 *
 * @remarks
 * - The file needs these names of the fixed runtime: `DisplayOptions`, `OutputFormats` and
 *   `ValidateBaseURL` in package `cmd` (task 799), `Credentials` in `internal/debugmiddleware` (task 797), and `Complete` and `PrintScript` in `internal/autocomplete` (task 801).
 * - `credentials` is the one list of the names credentials travel under: `main.go` redacts its messages by
 *   it, and task 798 hands the same variable to the debug middleware (ruling R45).
 * - The root command is built in `init`, so `generateManpages` can read it without an initialisation
 *   cycle.
 * - The man page and the scripts come from the command tree alone, with no clock, and a gzip header
 *   with no time, so two runs write the same bytes (F30 acceptance 5).
 */
export class CliRootCommandService {
  /**
   * Writes the file.
   *
   * @param context - what the CLI is written from.
   * @returns `pkg/cmd/cmd.go`.
   */
  buildFile(context: ICliWriteContext): IOutputFile {
    const { header, identity } = context;
    const environmentNames = listSelectableEnvironments(context.model).map(({ name }) => name);
    const lines = [
      'package cmd',
      '',
      'import (',
      '\t"compress/gzip"',
      '\t"context"',
      '\t"errors"',
      '\t"fmt"',
      '\t"net/url"',
      '\t"os"',
      '\t"path/filepath"',
      '\t"slices"',
      '\t"strings"',
      '',
      ...toImportLines([
        { name: null, path: `${identity.modulePath}/internal/autocomplete` },
        { name: null, path: `${identity.modulePath}/internal/debugmiddleware` },
        { name: 'docs', path: 'github.com/urfave/cli-docs/v3' },
        { name: null, path: 'github.com/urfave/cli/v3' },
      ]),
      ')',
      '',
      `// Command is the root command of ${identity.binaryName}.`,
      'var Command *cli.Command',
      '',
      ...toCredentialLines(listCredentialNames(context.model)),
      '',
      ...this.buildEnvironmentLines(environmentNames),
      'func init() {',
      '\tCommand = &cli.Command{',
      `\t\tName:            ${toGoStringLiteral(identity.binaryName)},`,
      `\t\tUsage:           ${toGoStringLiteral(`CLI for the ${context.model.client.className} API`)},`,
      '\t\tVersion:         Version,',
      '\t\tSuggest:         true,',
      '\t\tHideHelpCommand: true,',
      '\t\tFlags: []cli.Flag{',
      ...this.buildFlagLines(context, environmentNames).map((line) => `\t\t\t${line}`),
      '\t\t},',
      '\t\tCommands: []*cli.Command{',
      ...this.buildCommandLines(context).map((line) => `\t\t\t${line}`),
      '\t\t},',
      '\t}',
      '}',
      '',
      ...formatValidatorLines,
      '',
      ...commandHelperLines,
      '',
      ...redactionLines,
      '',
      ...toManpageFunctionLines(identity.binaryName),
    ];
    return { path: 'pkg/cmd/cmd.go', content: `${header}${lines.join('\n')}\n` };
  }

  /** The names `--environment` takes, and its check; nothing for a client with one environment. */
  private buildEnvironmentLines(environmentNames: readonly string[]): string[] {
    if (environmentNames.length === 0) {
      return [];
    }
    return [
      '// environments are the names --environment takes.',
      `var environments = []string{${environmentNames.map(toGoStringLiteral).join(', ')}}`,
      '',
      '// validateEnvironment refuses a name that is not one of environments.',
      'func validateEnvironment(name string) error {',
      '\tif !slices.Contains(environments, name) {',
      '\t\treturn fmt.Errorf("environment %q is not one of: %s", name, strings.Join(environments, ", "))',
      '\t}',
      '\treturn nil',
      '}',
      '',
    ];
  }

  /** The global flags, in the pins' order (appendix A.4 to A.6), the client's options last but one. */
  private buildFlagLines(
    { model }: ICliWriteContext,
    environmentNames: readonly string[],
  ): string[] {
    const { defaultErrorFormat = CliOutputFormat.auto, defaultFormat = CliOutputFormat.auto } =
      model.cliTarget ?? {};
    return [
      ...this.buildFlag('BoolFlag', 'debug', 'Log each request and response, without credentials'),
      ...this.buildFlag('StringFlag', 'base-url', 'The base URL to send requests to', [
        'Validator: func(value string) error { return ValidateBaseURL(value, "--base-url") },',
      ]),
      ...this.buildFormatFlag('format', 'How to print a response', defaultFormat),
      ...this.buildFormatFlag('format-error', 'How to print an error', defaultErrorFormat),
      ...this.buildFlag('StringFlag', 'transform', 'A GJSON path to apply to a response'),
      ...this.buildFlag('StringFlag', 'transform-error', 'A GJSON path to apply to an error'),
      ...this.buildFlag('BoolFlag', 'raw-output', 'Print a string without its quotes', [
        'Aliases: []string{"r"},',
      ]),
      ...listClientFlags(model).flatMap((flag) => this.buildOptionFlag(flag)),
      ...(environmentNames.length === 0
        ? []
        : this.buildFlag(
            'StringFlag',
            'environment',
            `The environment to send requests to (one of: ${environmentNames.join(', ')})`,
            ['Validator: validateEnvironment,'],
          )),
    ];
  }

  /** A flag that takes one of the runtime's `OutputFormats`. */
  private buildFormatFlag(name: string, purpose: string, value: CliOutputFormat): string[] {
    return [
      '&cli.StringFlag{',
      `\tName:      ${toGoStringLiteral(name)},`,
      `\tUsage:     ${toGoStringLiteral(`${purpose} (one of: `)} + strings.Join(OutputFormats, ", ") + ")",`,
      `\tValue:     ${toGoStringLiteral(value)},`,
      '\tValidator: validateFormat,',
      '},',
    ];
  }

  /** A client option's flag, which its environment variable fills when it is not given (A.5). */
  private buildOptionFlag({ flagName, option }: ICliClientFlag): string[] {
    const { description, environmentVariable, name } = option;
    return this.buildFlag(
      toClientFlagType(option),
      flagName,
      toFlagHelpText(description ?? `The client option ${name}`),
      environmentVariable === null
        ? []
        : [`Sources: cli.EnvVars(${toGoStringLiteral(environmentVariable)}),`],
    );
  }

  /**
   * Writes one flag, its values lined up as `gofmt` lines them up.
   *
   * @param type - its `urfave/cli` type.
   * @param name - its name.
   * @param usage - its help text.
   * @param fields - its other fields, each `Key: value,`.
   */
  private buildFlag(
    type: string,
    name: string,
    usage: string,
    fields: readonly string[] = [],
  ): string[] {
    return [
      `&cli.${type}{`,
      ...alignFields([
        `Name: ${toGoStringLiteral(name)},`,
        `Usage: ${toGoStringLiteral(usage)},`,
        ...fields,
      ]).map((line) => `\t${line}`),
      '},',
    ];
  }

  /** The `$client` commands, each group with its commands, then the hidden commands. */
  private buildCommandLines({ tree }: ICliWriteContext): string[] {
    return [
      ...tree.clientCommands.map(({ goVariable }) => `&${goVariable},`),
      ...tree.groups.flatMap((group) => this.buildGroupLines(group)),
      ...manpageCommandLines,
      ...completionCommandLines,
    ];
  }

  /** One resource's group (appendix A.7). */
  private buildGroupLines({ deprecation, leaves, name }: ICliCommandGroup): string[] {
    const usage = toHelpText(toMarkedUsage('', deprecation));
    return [
      '{',
      `\tName:     ${toGoStringLiteral(name)},`,
      ...(usage === '' ? [] : [`\tUsage:    ${toGoStringLiteral(usage)},`]),
      '\tCategory: "API RESOURCE",',
      '\tSuggest:  true,',
      '\tCommands: []*cli.Command{',
      ...leaves.map(({ goVariable }) => `\t\t&${goVariable},`),
      '\t},',
      '},',
    ];
  }
}
