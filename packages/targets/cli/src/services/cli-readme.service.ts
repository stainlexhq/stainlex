import { CliOutputFormat, type ISdkModel } from '@stainlex/sdk-model';
import { ReadmeSectionKind } from '@stainlex/writer-kit';

import {
  listClientFlags,
  listSelectableEnvironments,
} from '../constants/cli-client-flag.constant.js';
import { toHelpText } from '../constants/cli-help-text.constant.js';
import { cliReadmeText } from '../constants/cli-readme-text.constant.js';
import type { ICliModuleIdentity } from '../interfaces/i-cli-module-identity.js';
import type { CliModuleIdentityService } from './cli-module-identity.service.js';

/** What a Homebrew tap's repository name starts with, which `brew` leaves out. */
const homebrewRepositoryPrefix = 'homebrew-';

/** Wraps lines in a shell code fence, longer than any run of backticks in them. */
const fence = (lines: readonly string[]): string => {
  const runs = lines.join('\n').match(/`+/gu) ?? [];
  const marker = '`'.repeat(Math.max(3, ...runs.map(({ length }) => length + 1)));
  return [`${marker}sh`, ...lines, marker].join('\n');
};

/** Spec text as one line of a table or a list: shown as it is written, with no HTML, link, code or cell end. */
const toCell = (text: string): string =>
  toHelpText(text)
    .trim()
    .replace(/\s+/gu, ' ')
    .replace(/[\\<[`|]/gu, '\\$&');

/** A link's address in angle brackets, which only a line break or one of them would end. */
const toLinkAddress = (url: string): string => `<${url.replace(/[<>\s]/gu, encodeURIComponent)}>`;

/**
 * Writes the CLI README's sections (F30, F34, M10 task 811). The prose is stainlex's own.
 *
 * @remarks
 * Its credentials are shown through environment variables first, since a flag's value stays in the shell's
 * history (design D206).
 */
export class CliReadmeService {
  /**
   * @param cliModuleIdentityService - resolves the names the sections hold.
   */
  constructor(private readonly cliModuleIdentityService: CliModuleIdentityService) {}

  /**
   * Writes one section.
   *
   * @param kind - a kind of the profile's plan.
   * @param model - the SDK model.
   * @param usageExample - the command line of a method, or `null` when none can be written.
   * @returns the section, or `null` for one this CLI has nothing for.
   */
  renderSection(
    kind: ReadmeSectionKind,
    model: ISdkModel,
    usageExample: string | null,
  ): string | null {
    const identity = this.cliModuleIdentityService.resolveIdentity(model, new Map());
    const sections: Readonly<Partial<Record<ReadmeSectionKind, () => string>>> = {
      [ReadmeSectionKind.introduction]: () => this.buildIntroduction(model),
      [ReadmeSectionKind.installation]: () => this.buildInstallation(model, identity),
      [ReadmeSectionKind.usage]: () => this.buildUsage(identity, usageExample),
      [ReadmeSectionKind.environmentVariables]: () => this.buildEnvironmentVariables(model),
      [ReadmeSectionKind.globalFlags]: () => this.buildGlobalFlags(model),
    };
    const text = sections[kind]?.() ?? cliReadmeText[kind]?.join('\n') ?? null;
    return (
      text
        ?.replaceAll('{{binary}}', identity.binaryName)
        .replaceAll('{{sdk}}', identity.sdkModulePath) ?? null
    );
  }

  /** The title and what the CLI is. */
  private buildIntroduction({ client, docsUrl }: ISdkModel): string {
    const restApi = `${client.className} REST API`;
    return `# ${client.className} CLI\n\nThe command-line tool for the ${docsUrl === null ? restApi : `[${restApi}](${toLinkAddress(docsUrl)})`}.`;
  }

  /** `go install`, after Homebrew when the CLI is published there. */
  private buildInstallation(
    { cliTarget }: ISdkModel,
    { binaryName, goVersion, modulePath }: ICliModuleIdentity,
  ): string {
    const [owner = '', repository = ''] = cliTarget?.homebrewTapRepo?.split('/') ?? [];
    const tap = repository.startsWith(homebrewRepositoryPrefix)
      ? repository.slice(homebrewRepositoryPrefix.length)
      : repository;
    return [
      '## Installation',
      ...(repository === ''
        ? []
        : ['### With Homebrew', fence([`brew install ${owner}/${tap}/${binaryName}`])]),
      '### With Go',
      `You need Go ${goVersion} or later.`,
      fence([`go install '${modulePath}/cmd/${binaryName}@latest'`]),
      'Go puts the program in the `bin` folder of `go env GOPATH`, which must be in your `PATH`.',
    ].join('\n\n');
  }

  /** How a command is written, with one of the API's own. */
  private buildUsage({ binaryName }: ICliModuleIdentity, usageExample: string | null): string {
    return [
      '## Usage',
      'The CLI has one command for each method of the API, under its resource:',
      fence([`${binaryName} [global flags] <resource> <command> [flags]`]),
      ...(usageExample === null ? [] : ['For example:', fence([usageExample])]),
      'Add `--help` to any command to see its flags. An object can be written as YAML or JSON, and its fields have flags of their own, as `--<flag>.<field>`. Repeat the flag of a list, or of a field that is a list, once for each element.',
      'A command also reads its parameters as YAML or JSON from standard input. A flag wins over the same field of that input.',
    ].join('\n\n');
  }

  /** The variables that set a client option, and the base URL's. */
  private buildEnvironmentVariables(model: ISdkModel): string {
    const rows = listClientFlags(model).flatMap(({ flagName, option }) =>
      option.environmentVariable === null
        ? []
        : [
            {
              variable: option.environmentVariable,
              text: option.description ?? `The client option ${option.name}`,
              flag: `\`--${flagName}\``,
            },
          ],
    );
    return [
      '## Environment variables',
      '',
      '| Environment variable | Flag | Description |',
      '| --- | --- | --- |',
      ...rows.map(({ flag, text, variable }) => `| \`${variable}\` | ${flag} | ${toCell(text)} |`),
      `| \`${model.client.environmentVariablePrefix}_BASE_URL\` | \`--base-url\` | The base URL to send requests to |`,
      '',
      'A flag wins over its variable. Prefer the variable for a credential: a flag stays in the history of your shell.',
    ].join('\n');
  }

  /** The flags every command takes, which are written before the resource. */
  private buildGlobalFlags(model: ISdkModel): string {
    const environments = listSelectableEnvironments(model).map(({ name }) => `\`${name}\``);
    const formats = Object.values(CliOutputFormat)
      .map((format) => `\`${format}\``)
      .join(', ');
    return [
      '## Global flags',
      '',
      'Write these before the resource, since a command can have a flag of the same name:',
      '',
      ...listClientFlags(model).map(
        ({ flagName, option }) =>
          `- \`--${flagName}\`: ${toCell(option.description ?? `The client option ${option.name}`)}`,
      ),
      ...(environments.length === 0
        ? []
        : [`- \`--environment\`: The environment to send requests to: ${environments.join(', ')}`]),
      '- `--base-url`: The base URL to send requests to',
      `- \`--format\`: How to print a response: ${formats}`,
      '- `--format-error`: How to print an error, in the same formats',
      '- `--transform`: A [GJSON path](https://github.com/tidwall/gjson/blob/master/SYNTAX.md) to apply to a response',
      '- `--transform-error`: A GJSON path to apply to an error',
      '- `--raw-output`, `-r`: Print a string without its quotes',
      '- `--debug`: Log each request and response, without credentials',
      '- `--help`, `--version`',
    ].join('\n');
  }
}
