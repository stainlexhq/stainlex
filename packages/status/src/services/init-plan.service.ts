import {
  AssertionSource,
  ComparisonOperator,
  type IMonitorCheckFile,
  type IPlannedFile,
} from '@stainlex/monitor';

import {
  environmentFileMode,
  localTryUrls,
  statusImageUserId,
  statusInitFiles,
} from '../constants/status-init-files.constant.js';
import type { IInitPlanSources } from '../interfaces/i-init-plan-sources.js';
import type { IStatusInitAddresses } from '../interfaces/i-status-init-addresses.js';
import type { IStoreKeyVariables } from '../interfaces/i-store-key-variables.js';
import { resolvePublishHeaders } from './publish-headers.function.js';

/** The name of the check, which is also the start of its file's name. */
const pageCheckName = 'status-page';

/**
 * Plans the files of `status init` (F50, design part 1 §0.1): `status.yml`, `compose.yml`, `.env` and a monitor check for
 * the page.
 *
 * @remarks
 * The same options, environment and version give the same bytes. The store's key is in `.env` and in no other file.
 */
export class InitPlanService {
  /** @param sources - the template, the version, and the names of the variables. */
  constructor(private readonly sources: IInitPlanSources) {}

  /**
   * Plans every file.
   *
   * @param addresses - the checked addresses.
   * @param environment - the variables the page's store is opened with; only those of its own set and the region are used.
   * @returns the files, LF, in the order they are written.
   */
  plan(
    addresses: IStatusInitAddresses,
    environment: Readonly<Record<string, string>>,
  ): IPlannedFile[] {
    const check = this.buildPageCheck(addresses.publicUrl);
    return [
      { path: statusInitFiles.config, text: this.renderConfig(addresses), check: null },
      { path: statusInitFiles.compose, text: this.renderCompose(addresses), check: null },
      {
        path: statusInitFiles.environment,
        text: this.renderEnvironment(environment),
        check: null,
        mode: environmentFileMode,
      },
      {
        path: statusInitFiles.pageCheck,
        text: this.sources.checkRenderer.toYaml(
          check,
          'Watches the status page itself. Written by `stainlex status init`.\nTo be told when it fails, add an alert channel in monitors/config.yml.',
        ),
        check,
      },
    ];
  }

  /** The smallest `status.yml` that runs, and the one proxy of `compose.yml`. */
  private renderConfig({ publicUrl, adminUrl, publishTo }: IStatusInitAddresses): string {
    return `# The settings of your status page. \`stainlex status schema\` prints all of them.
# No key belongs in this file: the keys of the stores are in .env.
publicUrl: ${publicUrl}
adminUrl: ${adminUrl}
publishTo: ${publishTo}
# The proxy in compose.yml. Add one for each other proxy or CDN in front of it, and name its addresses in compose.yml too.
trustedProxies: 1
`;
  }

  /** The three sets of variables; the page's own is filled in with what is known. */
  private renderEnvironment(environment: Readonly<Record<string, string>>): string {
    const { storeKeyVariables, regionVariable } = this.sources;
    const region = environment[regionVariable];
    return [
      '# The keys of your stores, for compose.yml. Never commit this file or send it to anyone.',
      '# A store with no key here is opened with the standard AWS credentials of this server.',
      '# Set a region only if the provider names one for the bucket. Cloudflare R2 needs none.',
      ...(region === undefined ? [] : ['', this.renderVariable(regionVariable, region)]),
      '',
      '# The public store: publishTo in status.yml.',
      ...this.renderStoreSet(storeKeyVariables.page, environment),
      '',
      '# The private store of the backups: backupTo in status.yml. Give it a key of its own.',
      ...this.renderStoreSet(storeKeyVariables.backup, {}),
      '',
      "# The store of the monitor's history: monitorHistory in status.yml. Give it a key that may only read.",
      '# It is an S3 store, one like it, Cloud Storage or a folder. A history in Cloudflare D1 has no status feed to read.',
      ...this.renderStoreSet(storeKeyVariables.monitorHistory, {}),
      '',
    ].join('\n');
  }

  private renderStoreSet(
    { endpoint, accessKeyId, secretAccessKey, region }: IStoreKeyVariables,
    environment: Readonly<Record<string, string>>,
  ): string[] {
    return [endpoint, accessKeyId, secretAccessKey, region].map((name) =>
      this.renderVariable(name, environment[name] ?? ''),
    );
  }

  /** One line of `.env`. Compose takes text in single quotes as it is, a `$` too. */
  private renderVariable(name: string, value: string): string {
    return value === '' ? `${name}=` : `${name}='${value.replaceAll("'", String.raw`\'`)}'`;
  }

  /** The template with its slots filled; the lines of a slot that this setup does not need are left out. */
  private renderCompose(addresses: IStatusInitAddresses): string {
    const { composeTemplate, stainlexVersion } = this.sources;
    const isLocalTry = addresses.publicUrl === localTryUrls.page;
    const folder = this.toFolderPath(addresses.publishTo);
    const linesBySlot: Readonly<Record<string, readonly string[]>> = {
      __STAINLEX_STATUS_USER__: folder === null ? [] : this.listUserLines(),
      __STAINLEX_STATUS_PAGE_FOLDER__: folder === null ? [] : [`- ./${folder}:/work/${folder}`],
      __STAINLEX_PROXY_PAGE_FOLDER__: folder === null ? [] : [`- ./${folder}:/page:ro`],
      // The proxy's own network, so that the check reaches the page at the address that this machine uses.
      __STAINLEX_MONITOR_NETWORK__: isLocalTry ? ['network_mode: service:proxy'] : [],
      __STAINLEX_PROXY_PORTS__: this.listPorts(isLocalTry),
      __STAINLEX_PROXY_SITES__: this.listSiteLines(addresses, folder !== null),
    };
    return composeTemplate
      .replaceAll('\r\n', '\n')
      .replaceAll('__STAINLEX_IMAGE_VERSION__', this.toImageVersion(stainlexVersion))
      .replace(/^( *)# (__STAINLEX_\w+__)\n/gm, (_line, indent: string, slot: string) =>
        (linesBySlot[slot] ?? []).map((line) => `${indent}${line}\n`).join(''),
      );
  }

  /** The container runs as the owner of the page's folder, or it could not write there. */
  private listUserLines(): string[] {
    const { hostUser } = this.sources;
    if (hostUser === null || hostUser.userId === statusImageUserId) {
      return [];
    }
    return [
      '# You, the owner of the folder of the page.',
      `user: '${String(hostUser.userId)}:${String(hostUser.groupId)}'`,
    ];
  }

  private listPorts(isLocalTry: boolean): string[] {
    return isLocalTry
      ? [localTryUrls.admin, localTryUrls.page].map((url) => {
          const { port } = new URL(url);
          return `- '127.0.0.1:${port}:${port}'`;
        })
      : ["- '80:80'", "- '443:443'", "- '443:443/udp'"];
  }

  /** The Caddyfile: the admin, and the page too when it is a folder, which has no server of its own. */
  private listSiteLines(
    { publicUrl, adminUrl }: IStatusInitAddresses,
    isPageServed: boolean,
  ): string[] {
    const adminSite = [`${adminUrl} {`, '  reverse_proxy status:8080', '}'];
    if (!isPageServed) {
      return adminSite;
    }
    return [
      ...adminSite,
      `${publicUrl} {`,
      '  root * /page',
      '  try_files {path} {path}/index.html',
      `  header Cache-Control "${resolvePublishHeaders('index.html').cacheControl}"`,
      '  header Access-Control-Allow-Origin *',
      '  file_server {',
      '    hide .stainlex-publish',
      '  }',
      // Who opens the page before it is there must find it a moment later.
      '  handle_errors {',
      '    header Cache-Control no-store',
      '  }',
      '}',
    ];
  }

  /** The folder of a store such as `./page/`, as `page`; `null` for an object store. */
  private toFolderPath(publishTo: string): string | null {
    return publishTo.startsWith('./') ? publishTo.slice(2).replace(/\/$/, '') : null;
  }

  /** The image's tag for a release line, such as `0.5`, so that `docker compose pull` brings its fixes. */
  private toImageVersion(stainlexVersion: string): string {
    return stainlexVersion.split('.').slice(0, 2).join('.');
  }

  /** A check that opens the front page once a minute. */
  private buildPageCheck(publicUrl: string): IMonitorCheckFile {
    return {
      name: pageCheckName,
      description: 'The status page answers.',
      schedule: { every: '1m' },
      retries: 1,
      steps: [
        {
          name: 'open the front page',
          request: { method: 'GET', url: `${publicUrl}/` },
          assert: [{ source: AssertionSource.status, is: ComparisonOperator.equals, value: 200 }],
        },
      ],
    };
  }
}
