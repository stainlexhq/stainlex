import type { KeyPathService } from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';

import type { IClientModel } from '../interfaces/i-client-model.js';
import type { IClientOptionModel } from '../interfaces/i-client-option-model.js';
import type { IModelDeclarationContext } from '../interfaces/i-model-declaration-context.js';
import type { ISecurityRequirementModel } from '../interfaces/i-security-requirement-model.js';

/**
 * Reads the security alternatives against the client options that supply their credentials (F11):
 * reports a required option the alternatives do not all need, and names the options a generated
 * test can supply (P12-c, M2-Q17).
 */
export class SecurityRequirementService {
  /**
   * @param keyPathService - writes the config key path a finding names and locates it.
   */
  constructor(private readonly keyPathService: KeyPathService) {}

  /**
   * Reports `ClientOpt/UnnecessarilyRequired` (Warning) at `client_settings.opts.<name>` for each
   * option that is required and names a scheme that at least one alternative lacks, so `{}` beside
   * a key raises it for the key's option.
   *
   * @param options - the client options, in source order.
   * @param alternatives - every alternative of the effective root list and of each written
   *   operation's effective security; `{}` is an empty alternative.
   * @param context - the config, its positions and the collector.
   * @remarks
   * It is raised whatever the edition. When Stainless raises it is UNCONFIRMED: the specification
   * (S9) names only the code, so this is the brief's reading (M2-Q17). An operation whose own
   * `security` is `[]` contributes no alternative, so it raises nothing for any option, although
   * `[{}]` does; whether `[]` should count as a missing alternative is UNCONFIRMED.
   */
  reportUnnecessarilyRequired(
    options: readonly IClientOptionModel[],
    alternatives: ReadonlyArray<readonly ISecurityRequirementModel[]>,
    context: IModelDeclarationContext,
  ): void {
    for (const { name, securitySchemeName, isRequired } of options) {
      if (!isRequired || securitySchemeName === null) {
        continue;
      }
      const isMissingFromAnAlternative = alternatives.some(
        (alternative) => !alternative.some(({ schemeName }) => schemeName === securitySchemeName),
      );
      if (!isMissingFromAnAlternative) {
        continue;
      }
      const tokens = ['client_settings', 'opts', name];
      context.collector.add({
        code: 'ClientOpt/UnnecessarilyRequired',
        severity: DiagnosticSeverity.warning,
        message: `${this.keyPathService.format(tokens)} is required, but ${securitySchemeName} is missing from at least one security alternative, so a client that needs no credential cannot be built without it.`,
        location: this.keyPathService.locateConfigKey(context.configDocument, tokens),
        target: null,
        fix: `Set nullable: true on ${name}.`,
      });
    }
  }

  /**
   * Resolves what the generated test client and the client's header check read from the security:
   * the options stamped with `isSetInTestClient`, the test credentials and whether the root
   * security's `{}` alternative lets every request go without a credential. An operation's own `{}`
   * does not count: the pin shows the root case only (Honcho, R55).
   *
   * @param options - the client options, in source order.
   * @param rootAlternatives - the root security's alternatives.
   * @param alternativeLists - the root list's alternatives first, then each written operation's
   *   effective alternatives, in source order.
   * @returns the stamped options, `testCredentialOptionNames` and `isAuthenticationOptional`.
   */
  resolveTestClientSecurity(
    options: readonly IClientOptionModel[],
    rootAlternatives: ReadonlyArray<readonly ISecurityRequirementModel[]>,
    alternativeLists: ReadonlyArray<ReadonlyArray<readonly ISecurityRequirementModel[]>>,
  ): Pick<IClientModel, 'options' | 'testCredentialOptionNames' | 'isAuthenticationOptional'> {
    const testCredentialOptionNames = this.selectTestCredentialOptions(options, alternativeLists);
    return {
      options: this.stampTestClientOptions(options, testCredentialOptionNames),
      testCredentialOptionNames,
      isAuthenticationOptional: rootAlternatives.some(({ length }) => length === 0),
    };
  }

  /**
   * Names the options the generated test client sets so that every written operation's security is
   * satisfied: for each list of alternatives in turn, when none of its alternatives is already met by
   * the schemes chosen so far, the schemes of its first alternative some option supplies are added.
   *
   * @param options - the client options, in source order.
   * @param alternativeLists - the root list's alternatives first, then each written operation's
   *   effective alternatives, in source order. An empty alternative (`{}`) is never counted as met:
   *   the test client still sets a credential its list's other alternatives name, as the Honcho pin
   *   does for `[{HTTPBearer: []}, {}]` (`H tests/conftest.py:48,57@9be4f05`, ruling R51).
   * @returns the option names, in the options' source order; empty when no alternative qualifies.
   * @remarks
   * The SDK sends every credential it is configured with on every request, so one client that holds
   * the union passes every operation a mock checks. A single alternative (the first suppliable one)
   * left the operations needing another scheme unauthenticated against Prism (task 138). Stainless's
   * own Cloudflare tests set one alternative's options (`apiKey`, `apiEmail`, read at
   * `cloudflare-typescript@6dbe1fc4`); its mock's security check is UNCONFIRMED, so this rule is
   * stainlex's own (D38).
   */
  selectTestCredentialOptions(
    options: readonly IClientOptionModel[],
    alternativeLists: ReadonlyArray<ReadonlyArray<readonly ISecurityRequirementModel[]>>,
  ): string[] {
    const suppliedSchemes = new Set(
      options.flatMap(({ securitySchemeName }) => securitySchemeName ?? []),
    );
    const chosenSchemes = new Set<string>();
    for (const alternatives of alternativeLists) {
      const isMet = alternatives.some(
        (alternative) =>
          alternative.length > 0 &&
          alternative.every(({ schemeName }) => chosenSchemes.has(schemeName)),
      );
      const suppliable = alternatives.find(
        (alternative) =>
          alternative.length > 0 &&
          alternative.every(({ schemeName }) => suppliedSchemes.has(schemeName)),
      );
      if (!isMet && suppliable !== undefined) {
        suppliable.forEach(({ schemeName }) => chosenSchemes.add(schemeName));
      }
    }
    return options
      .filter(
        ({ securitySchemeName }) =>
          securitySchemeName !== null && chosenSchemes.has(securitySchemeName),
      )
      .map(({ name }) => name);
  }

  /**
   * Stamps `isSetInTestClient` on every option: the one place that decides which options the
   * generated test client sets (F35, M2c tasks 122 and 125).
   *
   * @param options - the built options.
   * @param testCredentialOptionNames - the options `selectTestCredentialOptions` names.
   * @returns the options, each set when it is required, `required_in_tests` or a test credential.
   */
  stampTestClientOptions(
    options: readonly IClientOptionModel[],
    testCredentialOptionNames: readonly string[],
  ): IClientOptionModel[] {
    return options.map((option) => ({
      ...option,
      isSetInTestClient:
        option.isRequired ||
        option.isRequiredInTests ||
        testCredentialOptionNames.includes(option.name),
    }));
  }
}
