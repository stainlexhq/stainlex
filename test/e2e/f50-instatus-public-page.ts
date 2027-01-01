import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';

import type { IJsonObject } from '../../packages/status-server/src/interfaces/i-json-value.js';
import {
  createPublicPageRule,
  type IInstatusAccount,
} from '../../packages/status-server/src/test-support/instatus-stand-in.spec-support.js';
import {
  instatusTestCertificate,
  instatusTestHosts,
  instatusTestPrivateKey,
} from './f50-instatus-certificate.ts';
import type { FolderPageStore } from './f50-page-store.ts';

/** A picture of one pixel. */
const picture = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/** The public page at Instatus, and the domain of the team, on this machine, over real HTTPS (F50, task 1910). */
export class InstatusPublicPage {
  /** What was asked for, as host and path, in order. */
  readonly requests: string[] = [];

  /** Every key that came with a question, which has to be none. */
  readonly sentKeys: string[] = [];

  /** Where the domain of the team leads: to this page of ours from the day of the switch on, and to Instatus while it is `null`. */
  ownPage: FolderPageStore | null = null;

  private readonly server: Server;

  /**
   * @param account - what Instatus holds.
   * @param draftIds - the updates that are drafts of postmortems, which the page does not show.
   */
  constructor(
    private readonly account: IInstatusAccount,
    private readonly draftIds: readonly string[],
  ) {
    const tls = { cert: instatusTestCertificate, key: instatusTestPrivateKey };
    this.server = createServer(tls, (request, response) => void this.answer(request, response));
  }

  /** The port on which it answers for every host. */
  get port(): number {
    return (this.server.address() as AddressInfo).port;
  }

  /** Starts to listen. */
  async open(): Promise<void> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
  }

  /** Stops. */
  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { headers, url: path = '/' } = request;
    const { authorization, host = '' } = headers;
    this.requests.push(`${host}${path}`);
    if (authorization !== undefined) this.sentKeys.push(authorization);
    if (host === instatusTestHosts.images) {
      response.writeHead(200, { 'Content-Type': 'image/png' }).end(picture);
      return;
    }
    if (host === instatusTestHosts.team && this.ownPage !== null) {
      const file = await this.ownPage.readPublic(path.slice(1));
      const { body } = file ?? (await this.ownPage.readPublic('404.html')) ?? { body: '' };
      response.writeHead(file === null ? 404 : 200).end(body);
      return;
    }
    const { address, status = 200, text } = this.answerAsInstatus(path);
    if (address === undefined) response.writeHead(status).end(text);
    else response.writeHead(302, { Location: new URL(address).pathname }).end();
  }

  /** @returns what Instatus shows to anybody: nothing of a private incident or a draft. */
  private answerAsInstatus(path: string): IInstatusAnswer {
    const isShown = ({ id }: IJsonObject): boolean => !this.draftIds.includes(id as string);
    const incidents = this.account.incidents
      .filter(({ visibilityState }) => visibilityState === 'PUBLISHED')
      .map((incident) => ({
        ...incident,
        updates: (incident.updates as readonly IJsonObject[]).filter(isShown),
      }));
    const answer = createPublicPageRule({ ...this.account, incidents })(path);
    if (typeof answer === 'string') throw new Error(`No answer for ${path}: ${answer}`);
    return answer;
  }
}

/** The parts of an answer that are used here. */
interface IInstatusAnswer {
  /** Where the question is led to. */
  address?: string;
  status?: number;
  text?: string;
}
