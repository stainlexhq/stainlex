import type { IStainlessConfig } from '@stainlex/config';
import type { ISdkModel } from '@stainlex/sdk-model';
import {
  type ILanguageProfile,
  type IOutputFile,
  packageManagerCommands,
} from '@stainlex/writer-kit';

/**
 * Writes the documents an SDK repository carries for the people around it: `CONTRIBUTING.md`,
 * `SECURITY.md` and `CODEOWNERS` (F34).
 *
 * @remarks
 * The prose is stainlex's own. The section headings are stainlex's own too, and UNCONFIRMED against
 * Stainless's output: the reference SDK's headings were searched for and not found (task 100). The
 * config keys honoured are `organization.security_contact` (else `organization.contact`),
 * `organization.security_policy_url`, `organization.security_policy_terms` and
 * `codeflow.code_owners`. A document whose keys are all absent is not written, because inventing a
 * contact address or an owner would be inventing a fact. Whether Stainless writes `SECURITY.md`
 * with none of its keys is UNCONFIRMED.
 */
export class OrganisationFilesService {
  /**
   * @param languageProfile - the target's profile, whose `renderContributingGuide` replaces the
   *   TypeScript guide; left out for the TypeScript writer.
   */
  constructor(private readonly languageProfile?: ILanguageProfile) {}

  /**
   * Builds the documents.
   *
   * @param model - the SDK model, for the client's name.
   * @param config - the validated config, for the organisation's security keys and the code owners.
   * @returns `CONTRIBUTING.md` always; `SECURITY.md` when the config gives a security contact, a
   *   contact, a policy URL or policy terms; and `CODEOWNERS` when `codeflow.code_owners` is not
   *   empty.
   */
  build(model: ISdkModel, config: IStainlessConfig): readonly IOutputFile[] {
    const files: IOutputFile[] = [this.buildContributing(model)];
    const security = this.buildSecurity(config);
    if (security !== null) {
      files.push(security);
    }
    const codeOwners = this.buildCodeOwners(config);
    if (codeOwners !== null) {
      files.push(codeOwners);
    }
    return files;
  }

  /**
   * Writes `CONTRIBUTING.md`: how to set up, which scripts to run, and where custom code lives.
   *
   * @param model - the SDK model, for the client's name and the package manager.
   * @remarks
   * The commands are the package manager's (`IClientModel.packageManager`), as the SDK's own scripts
   * use. Only the scripts the generated `package.json` defines are named, so the guide never
   * describes a command the repository lacks. `src/lib` is the directory regeneration never writes (F21, F37).
   */
  private buildContributing(model: ISdkModel): IOutputFile {
    const guide = this.languageProfile?.renderContributingGuide?.(model);
    if (guide !== undefined) {
      return { path: 'CONTRIBUTING.md', content: guide };
    }
    const { className, packageManager } = model.client;
    const { install, runScript } = packageManagerCommands[packageManager];
    const sections = [
      `# Contributing to the ${className} TypeScript library`,
      [
        '## Setting up',
        'Clone the repository, then install its dependencies:',
        this.fence([install]),
      ].join('\n\n'),
      [
        '## Scripts',
        'Run these from the repository root:',
        [
          `- \`${runScript} build\` compiles the library.`,
          `- \`${runScript} lint\` type-checks the library and its tests.`,
          `- \`${runScript} test\` runs the tests against a mock server, starting one if none is running.`,
          `- \`${runScript} mock\` starts the mock server on its own.`,
        ].join('\n'),
      ].join('\n\n'),
      [
        '## Adding your own code',
        'Most of this repository is generated from the API description, and a regeneration overwrites it. Put hand-written code in `src/lib`: the generator never writes there, so what you add survives every regeneration. Export it from your own entry point rather than editing generated files.',
      ].join('\n\n'),
    ];
    return { path: 'CONTRIBUTING.md', content: `${sections.join('\n\n')}\n` };
  }

  /**
   * Writes `SECURITY.md`: where to report a vulnerability, the policy link and any extra terms.
   *
   * @param config - the validated config.
   * @returns the file, or `null` when the config gives nothing to put in it (omitting the file then
   *   is UNCONFIRMED against Stainless).
   * @remarks
   * With a policy URL but no contact address, the reporting section sends the reader to the policy
   * and no address is invented.
   */
  private buildSecurity(config: IStainlessConfig): IOutputFile | null {
    const { organization } = config;
    const contact =
      this.readText(organization.security_contact) ?? this.readText(organization.contact);
    const policyUrl = this.readText(organization.security_policy_url);
    const terms = this.readText(organization.security_policy_terms);
    if (contact === null && policyUrl === null && terms === null) {
      return null;
    }
    const sections = ['# Security policy', this.buildReportingSection(contact, policyUrl)];
    if (terms !== null) {
      sections.push(['## Policy terms', terms].join('\n\n'));
    }
    return { path: 'SECURITY.md', content: `${sections.join('\n\n')}\n` };
  }

  /**
   * Writes the section that says where to report a vulnerability.
   *
   * @param contact - the address to email, or `null` when there is none.
   * @param policyUrl - the policy link, or `null` when there is none.
   * @returns the section. The contact is not validated as an email, so a URL there gives a
   *   `mailto:` link that does not work.
   */
  private buildReportingSection(contact: string | null, policyUrl: string | null): string {
    const lines = [
      '## Reporting a vulnerability',
      'Please do not report security problems in a public issue or pull request.',
    ];
    if (contact !== null) {
      lines.push(`Email [${contact}](mailto:${contact}) with the details, and we will respond.`);
    }
    if (policyUrl !== null) {
      lines.push(`The full security policy is at [${policyUrl}](${policyUrl}).`);
    }
    return lines.join('\n\n');
  }

  /**
   * Writes `CODEOWNERS`, one line per glob, in the config's order.
   *
   * @param config - the validated config.
   * @returns the file, or `null` when `codeflow.code_owners` is unset or empty.
   * @remarks
   * Order is kept because GitHub gives the last matching line precedence.
   */
  private buildCodeOwners(config: IStainlessConfig): IOutputFile | null {
    const entries = Object.entries(config.codeflow?.code_owners ?? {});
    if (entries.length === 0) {
      return null;
    }
    const lines = entries.map(([glob, owners]) => [glob, ...owners].join(' '));
    return { path: 'CODEOWNERS', content: `${lines.join('\n')}\n` };
  }

  /**
   * Reads an optional config string, treating a blank one as absent.
   *
   * @param value - the config value.
   * @returns the trimmed text, or `null` when it is unset or blank.
   */
  private readText(value: string | undefined): string | null {
    const text = value?.trim() ?? '';
    return text === '' ? null : text;
  }

  /**
   * Wraps lines in a shell code fence.
   *
   * @param lines - the code, without the fences.
   */
  private fence(lines: readonly string[]): string {
    return ['```sh', ...lines, '```'].join('\n');
  }
}
