import { runscopeConfirmNameAction } from '../constants/runscope-environment-names.constant.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IMappedEnvironment } from '../interfaces/i-mapped-environment.js';
import type { IMappedValue } from '../interfaces/i-mapped-value.js';
import type { IMonitorCheckFile } from '../interfaces/i-monitor-check-file.js';
import type { IMonitorEnvironmentConfig } from '../interfaces/i-monitor-environment-config.js';
import type { IRunscopeEnvironment } from '../interfaces/i-runscope-environment.js';
import type { IRunscopeEnvironmentSource } from '../interfaces/i-runscope-environment-source.js';
import type { ImportItemBuilderService } from './import-item-builder.service.js';
import type { RunscopeAuthMapperService } from './runscope-auth-mapper.service.js';
import type { RunscopeNotificationMapperService } from './runscope-notification-mapper.service.js';
import type { RunscopePayloadMapperService } from './runscope-payload-mapper.service.js';
import { reportLocations } from './runscope-location-report.function.js';
import { withoutKeys } from './without-keys.function.js';
/** The Runscope variable that holds the environment's base URL; it becomes the environment's `baseUrl`. */
/** The retries a check gets for `retry_on_failure: true`. */
const retriesOnFailure = 1;

/**
 * Maps a Runscope test environment, with the shared environment it names merged under it, to an `environments.yml`
 * entry and the check fields its settings become (mapping page sections 5, 7, 8 and 9).
 *
 * @remarks
 * Merging: each field is the test environment's when it sets it, else the shared one's; variables and headers merge
 * by name, the test environment's winning. Each item points at the environment that supplied the value,
 * `/environments/<index>` in the import source. One level of parent is read, as the API names one. Variable values
 * are copied as written for `ImportSecretService.moveSecrets` to scan next; an auth credential, a client certificate
 * and a webhook URL are never copied.
 */
export class RunscopeEnvironmentMapperService {
  /**
   * @param itemBuilder - builds the items.
   * @param payloadMapper - maps `headers`.
   * @param authMapper - maps `auth` (section 7).
   * @param notificationMapper - maps `emails`, `webhooks` and `integrations` (section 9).
   */
  constructor(
    private readonly itemBuilder: ImportItemBuilderService,
    private readonly payloadMapper: RunscopePayloadMapperService,
    private readonly authMapper: RunscopeAuthMapperService,
    private readonly notificationMapper: RunscopeNotificationMapperService,
  ) {}

  /**
   * Maps one test environment.
   *
   * @param environment - the test environment; one of `environments`.
   * @param environments - every environment of the import source, in its order, where the parent is looked up.
   * @param testName - the test the items belong to.
   * @returns the mapped environment, or `null` when it has neither a name nor an id to file it under, with every
   *   finding.
   */
  mapEnvironment(
    environment: IRunscopeEnvironment,
    environments: readonly IRunscopeEnvironment[],
    testName: string,
  ): IMappedValue<IMappedEnvironment> {
    const child = this.toSource(environment, environments, testName);
    const name = this.resolveName(environment);
    if (name === null) {
      const reason =
        'The environment has neither a name nor an id (environment.field:name and environment.field:id are UNCONFIRMED).';
      return {
        value: null,
        items: [this.itemBuilder.manual(child.site, reason, 'Name the environment by hand.')],
      };
    }
    const parent = this.findParent(child, environments, testName);
    const variables = this.mapVariables(child, parent.value);
    const headers = this.mapHeaders(child, parent.value);
    const checkSettings = this.mapCheckSettings(child, parent.value, environments);
    const channels = this.notificationMapper.mapChannels((field) =>
      this.ownerOf(field, child, parent.value),
    );
    const config = {
      ...variables.value,
      ...(headers.value !== null && { headers: headers.value }),
    };
    const items = [
      ...parent.items,
      ...variables.items,
      ...headers.items,
      ...checkSettings.items,
      ...channels.items,
      ...this.reportRunOptions(child, parent.value),
    ];
    return {
      value: {
        name,
        environment: config,
        checkSettings: {
          ...checkSettings.value,
          ...(channels.value !== null && { alerts: Object.keys(channels.value) }),
        },
        channels: channels.value ?? {},
      },
      items,
    };
  }

  /**
   * The name an environment is filed under in `environments.yml` and a check's `environment`.
   *
   * @param environment - the Runscope environment.
   * @returns its `name`, else its `id`, else `null`; both keys are UNCONFIRMED (`environment.field:*`).
   */
  resolveName(environment: IRunscopeEnvironment): string | null {
    return environment.name ?? environment.id ?? null;
  }

  private toSource(
    environment: IRunscopeEnvironment,
    environments: readonly IRunscopeEnvironment[],
    testName: string,
  ): IRunscopeEnvironmentSource {
    const index = environments.indexOf(environment);
    return {
      environment,
      site: { testName, stepIndex: null, sourcePath: `/environments/${index}` },
    };
  }

  private findParent(
    child: IRunscopeEnvironmentSource,
    environments: readonly IRunscopeEnvironment[],
    testName: string,
  ): IMappedValue<IRunscopeEnvironmentSource> {
    const parentId = child.environment.parent_environment_id;
    if (parentId === undefined) {
      return { value: null, items: [] };
    }
    const at = this.itemBuilder.child(child.site, 'parent_environment_id');
    const parent = environments.find((candidate) => candidate.id === parentId);
    if (parent === undefined) {
      const reason = `The shared environment "${parentId}" is not in the import source.`;
      const action = 'Import the shared environment too, or copy its values by hand.';
      return { value: null, items: [this.itemBuilder.manual(at, reason, action)] };
    }
    const reason = `The shared environment "${this.resolveName(parent) ?? parentId}" is merged under this one; this one's values win.`;
    return {
      value: this.toSource(parent, environments, testName),
      items: [this.itemBuilder.withChanges(at, reason)],
    };
  }

  /** The source that supplies a field: the test environment when it sets it, else the shared one. */
  private ownerOf(
    field: keyof IRunscopeEnvironment,
    child: IRunscopeEnvironmentSource,
    parent: IRunscopeEnvironmentSource | null,
  ): IRunscopeEnvironmentSource {
    return child.environment[field] !== undefined || parent === null ? child : parent;
  }

  /** The environment's `baseUrl` and `variables`: the `baseUrl` variable becomes the environment's own `baseUrl`. */
  private mapVariables(
    child: IRunscopeEnvironmentSource,
    parent: IRunscopeEnvironmentSource | null,
  ): IMappedValue<Partial<IMonitorEnvironmentConfig>> {
    const own = child.environment.initial_variables;
    const inherited = withoutKeys(parent?.environment.initial_variables, own);
    const sources: Array<[IRunscopeEnvironmentSource | null, Record<string, string>]> = [
      [parent, inherited],
      [child, own],
    ];
    const items = sources.flatMap(([source, variables]) => {
      const count = Object.keys(variables).length;
      if (source === null || count === 0) {
        return [];
      }
      const reason = `${count} variable(s) are written to environments.yml; a secret-shaped value moves to {{env.NAME}} (shape:environment.initial_variables is UNCONFIRMED).`;
      return [
        this.itemBuilder.withChanges(
          this.itemBuilder.child(source.site, 'initial_variables'),
          reason,
        ),
      ];
    });
    const { baseUrl, ...variables } = { ...inherited, ...own };
    const value: Partial<IMonitorEnvironmentConfig> = {
      ...(baseUrl !== undefined && { baseUrl }),
      ...(Object.keys(variables).length > 0 && { variables }),
    };
    return { value, items };
  }

  private mapHeaders(
    child: IRunscopeEnvironmentSource,
    parent: IRunscopeEnvironmentSource | null,
  ): IMappedValue<Record<string, string>> {
    const authOwner = this.ownerOf('auth', child, parent);
    const auth = this.authMapper.mapAuth(
      authOwner.environment.auth,
      this.itemBuilder.child(authOwner.site, 'auth'),
      this.resolveName(authOwner.environment) ?? '',
    );
    const own = this.payloadMapper.mapHeaders(child.environment.headers, child.site);
    const inherited =
      parent === null
        ? { value: null, items: [] }
        : this.payloadMapper.mapHeaders(
            withoutKeys(parent.environment.headers, child.environment.headers),
            parent.site,
          );
    const headers = { ...inherited.value, ...auth.value, ...own.value };
    return {
      value: Object.keys(headers).length === 0 ? null : headers,
      items: [...inherited.items, ...own.items, ...auth.items],
    };
  }

  private mapCheckSettings(
    child: IRunscopeEnvironmentSource,
    parent: IRunscopeEnvironmentSource | null,
    environments: readonly IRunscopeEnvironment[],
  ): IMappedValue<Pick<IMonitorCheckFile, 'retries' | 'notify' | 'slack'>> {
    const retryOwner = this.ownerOf('retry_on_failure', child, parent);
    const emailsOwner = this.ownerOf('emails', child, parent);
    const integrationsOwner = this.ownerOf('integrations', child, parent);
    const retries = this.mapRetries(retryOwner);
    const notify = this.notificationMapper.mapEmails(
      emailsOwner.environment.emails,
      emailsOwner.site,
    );
    const slack = this.notificationMapper.mapIntegrations(
      integrationsOwner.environment.integrations,
      integrationsOwner.site,
      environments.flatMap((environment) => environment.integrations ?? []),
    );
    return {
      value: {
        ...(retries.value !== null && { retries: retries.value }),
        ...(notify.value !== null && { notify: notify.value }),
        ...(slack.value !== null && { slack: slack.value }),
      },
      items: [...retries.items, ...notify.items, ...slack.items],
    };
  }

  private mapRetries(owner: IRunscopeEnvironmentSource): IMappedValue<number> {
    const retry = owner.environment.retry_on_failure;
    if (retry === undefined) {
      return { value: null, items: [] };
    }
    const at = this.itemBuilder.child(owner.site, 'retry_on_failure');
    if (!retry) {
      return { value: null, items: [this.itemBuilder.exact(at, 'No retry: retries stays 0.')] };
    }
    const reason = `retry_on_failure becomes retries: ${retriesOnFailure}; a failed run is retried once from step 1, 1 000 ms later. Runscope's retry count and delay are UNCONFIRMED.`;
    const item = this.itemBuilder.exact(at, reason, runscopeConfirmNameAction);
    return { value: retriesOnFailure, items: [item] };
  }

  /** `stop_on_failure`, `verify_ssl`, `preserve_cookies`, `client_certificate`, `regions` and `remote_agents`. */
  private reportRunOptions(
    child: IRunscopeEnvironmentSource,
    parent: IRunscopeEnvironmentSource | null,
  ): IImportItem[] {
    const at = (field: keyof IRunscopeEnvironment): IRunscopeEnvironmentSource =>
      this.ownerOf(field, child, parent);
    return [
      ...this.reportStopOnFailure(at('stop_on_failure')),
      ...this.reportTransportOptions(at('verify_ssl'), at('preserve_cookies')),
      ...this.reportClientCertificate(at('client_certificate')),
      ...reportLocations(this.itemBuilder, at('regions'), at('remote_agents')),
    ];
  }

  private reportStopOnFailure(owner: IRunscopeEnvironmentSource): IImportItem[] {
    if (owner.environment.stop_on_failure === undefined) {
      return [];
    }
    const reason = `stop_on_failure is ${String(owner.environment.stop_on_failure)}; its Runscope behaviour is UNCONFIRMED. stainlex always ends an attempt at the first failed step.`;
    const action =
      'Check the step order still makes sense when the first failed step ends the run.';
    const at = this.itemBuilder.child(owner.site, 'stop_on_failure');
    return [this.itemBuilder.manual(at, reason, action)];
  }

  private reportTransportOptions(
    sslOwner: IRunscopeEnvironmentSource,
    cookiesOwner: IRunscopeEnvironmentSource,
  ): IImportItem[] {
    const items: IImportItem[] = [];
    const verifySsl = sslOwner.environment.verify_ssl;
    const sslAt = this.itemBuilder.child(sslOwner.site, 'verify_ssl');
    if (verifySsl === true) {
      items.push(
        this.itemBuilder.exact(sslAt, 'TLS certificates are verified, as stainlex always does.'),
      );
    } else if (verifySsl === false) {
      const reason = 'verify_ssl is false and stainlex has no option to skip TLS verification.';
      items.push(this.itemBuilder.manual(sslAt, reason, 'Give the host a valid certificate.'));
    }
    const preserveCookies = cookiesOwner.environment.preserve_cookies;
    const cookiesAt = this.itemBuilder.child(cookiesOwner.site, 'preserve_cookies');
    if (preserveCookies === false) {
      items.push(
        this.itemBuilder.exact(cookiesAt, 'No cookies carry across steps, as in stainlex.'),
      );
    } else if (preserveCookies === true) {
      const reason = 'preserve_cookies is true and stainlex carries no cookies across steps.';
      const action = 'Extract the Set-Cookie header and send it as a Cookie header in later steps.';
      items.push(this.itemBuilder.manual(cookiesAt, reason, action));
    }
    return items;
  }

  private reportClientCertificate(owner: IRunscopeEnvironmentSource): IImportItem[] {
    if (owner.environment.client_certificate === undefined) {
      return [];
    }
    const at = this.itemBuilder.child(owner.site, 'client_certificate');
    const reason =
      'A client certificate is not supported in phase 1; it is a secret and is never copied (shape:environment.client_certificate is UNCONFIRMED).';
    return [
      this.itemBuilder.manual(
        at,
        reason,
        'Keep the test in Runscope until stainlex supports client certificates.',
      ),
    ];
  }
}
