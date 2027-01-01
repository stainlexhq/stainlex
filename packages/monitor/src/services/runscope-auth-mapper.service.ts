import {
  runscopeBasicAuthType,
  runscopeManualAuthTypes,
} from '../constants/runscope-environment-names.constant.js';
import type { IImportSite } from '../interfaces/i-import-site.js';
import type { IMappedValue } from '../interfaces/i-mapped-value.js';
import type { IMonitorRequestConfig } from '../interfaces/i-monitor-request-config.js';
import type { IRunscopeAuth } from '../interfaces/i-runscope-auth.js';
import type { ImportItemBuilderService } from './import-item-builder.service.js';
import type { ImportSecretService } from './import-secret.service.js';

/** The header a converted Basic auth is sent in. */
const authorizationHeader = 'Authorization';

/**
 * Maps a Runscope `auth` object, on a step or an environment, to request headers (mapping page section 7).
 *
 * @remarks
 * No credential is ever read into the result: Basic auth becomes `Authorization: Basic {{env.NAME}}`, where the
 * variable holds the encoded credential the user sets, and every other kind is `manual`. The Basic shape
 * (`auth_type: basic`, `username`, `password`) is confirmed by a real export; the other `auth_type` values are
 * UNCONFIRMED (`auth.type:*`, `shape:step.auth`).
 */
export class RunscopeAuthMapperService {
  /**
   * @param itemBuilder - builds the items.
   * @param importSecretService - names the variable the credential is read from.
   */
  constructor(
    private readonly itemBuilder: ImportItemBuilderService,
    private readonly importSecretService: ImportSecretService,
  ) {}

  /**
   * Maps one `auth` object.
   *
   * @param auth - the Runscope auth; absent or empty gives nothing.
   * @param site - the site of the `auth` object itself.
   * @param ownerName - names the variable: the test and step (`checkout step 0`) or the environment name, so one
   *   shared environment's credential keeps one name.
   * @returns the `Authorization` header for Basic auth, else `null`, with one item. The item names the variable
   *   to set, never the username or password.
   */
  mapAuth(
    auth: IRunscopeAuth | undefined,
    site: IImportSite,
    ownerName: string,
  ): IMappedValue<Record<string, string>> {
    if (auth === undefined || Object.keys(auth).length === 0) {
      return { value: null, items: [] };
    }
    const authType = auth.auth_type ?? 'unknown';
    if (authType === runscopeBasicAuthType) {
      return this.mapBasicAuth(site, ownerName);
    }
    const conversion = runscopeManualAuthTypes.get(authType);
    if (conversion === undefined) {
      const reason = `The auth type "${authType}" is not on the mapping page. Credentials are never copied.`;
      const action =
        'Send an Authorization header built from {{env.NAME}} values, or fetch a token in an earlier request step and extract it.';
      return { value: null, items: [this.itemBuilder.manual(site, reason, action)] };
    }
    const reason = `${conversion.reason} Credentials are never copied.`;
    return { value: null, items: [this.itemBuilder.manual(site, reason, conversion.action)] };
  }

  /**
   * Maps a step's `auth` (F48, 2026-12-12). Basic auth whose username or password holds a `{{…}}` template becomes
   * `basicAuth` with the templates as written, so the header is built at run time from the variables; a literal
   * password in it is moved to `{{env.NAME}}` by the secret pass. Any other auth maps as {@link mapAuth} does.
   *
   * @param auth - the step's Runscope auth.
   * @param site - the site of the `auth` object.
   * @param ownerName - names the variable of literal Basic credentials: the test and step.
   * @returns `basicAuth`, or the `Authorization` header in `headers`, or `null`, with the items.
   */
  mapStepAuth(
    auth: IRunscopeAuth | undefined,
    site: IImportSite,
    ownerName: string,
  ): IMappedValue<Pick<IMonitorRequestConfig, 'headers' | 'basicAuth'>> {
    if (auth !== undefined && this.isTemplatedBasicAuth(auth)) {
      const reason =
        'Basic auth built from variables becomes basicAuth: the Authorization header is built at run time from the username and password templates.';
      const basicAuth = { username: auth.username ?? '', password: auth.password ?? '' };
      return { value: { basicAuth }, items: [this.itemBuilder.exact(site, reason)] };
    }
    const mapped = this.mapAuth(auth, site, ownerName);
    return { value: mapped.value === null ? null : { headers: mapped.value }, items: mapped.items };
  }

  /** Whether the auth is Basic with a `{{…}}` template in its username or password. */
  private isTemplatedBasicAuth(auth: IRunscopeAuth): boolean {
    const texts = [auth.username ?? '', auth.password ?? ''];
    return auth.auth_type === runscopeBasicAuthType && texts.some((text) => text.includes('{{'));
  }

  private mapBasicAuth(site: IImportSite, ownerName: string): IMappedValue<Record<string, string>> {
    const variable = this.importSecretService.toEnvironmentName(`${ownerName} basic auth`);
    const reason = `Basic auth becomes an ${authorizationHeader} header reading {{env.${variable}}}; the username and password are never copied.`;
    const action = `Set ${variable} to the base64 of the Runscope username and password joined by a colon.`;
    return {
      value: { [authorizationHeader]: `Basic {{env.${variable}}}` },
      items: [this.itemBuilder.exact(site, reason, action)],
    };
  }
}
