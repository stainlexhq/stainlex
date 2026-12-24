import { createServer, type AddressInfo, type Socket } from 'node:net';
import { TLSSocket } from 'node:tls';

import {
  testOnlySmtpCertificate,
  testOnlySmtpPrivateKey,
} from './test-only-smtp-tls.spec-support.js';

/** A running loopback SMTP relay: where to reach it and what it saw. */
export interface ILoopbackSmtpRelay {
  /** The port on 127.0.0.1. */
  port: number;
  /** Every command line received, in order, with the AUTH credentials and the message body left out. */
  commands: string[];
  /** The message body of each accepted message, as the relay received it after dot-unstuffing. */
  messages: string[];
  /** Stops the relay. */
  close(): Promise<void>;
}

/** The reply to each command the relay answers with more than `250 ok`. */
const commandReplies: Readonly<Record<string, string>> = {
  AUTH: '235 2.7.0 accepted',
  DATA: '354 go ahead',
  QUIT: '221 bye',
};

/**
 * One connection of the relay: reads command lines, upgrades to TLS on `STARTTLS`, and collects message bodies.
 */
class RelayConnection {
  private buffer = '';
  private body: string[] | null = null;

  constructor(
    private socket: Socket,
    private readonly relay: ILoopbackSmtpRelay,
    private isSecure = false,
  ) {
    this.listen();
  }

  /** Reads the socket's data line by line. */
  private listen(): void {
    this.socket.on('error', () => undefined);
    this.socket.on('data', (chunk) => {
      this.buffer += chunk.toString('utf8');
      let end = this.buffer.indexOf('\r\n');
      while (end !== -1 && this.socket.listenerCount('data') > 0) {
        const line = this.buffer.slice(0, end);
        this.buffer = this.buffer.slice(end + 2);
        this.handleLine(line);
        end = this.buffer.indexOf('\r\n');
      }
    });
  }

  /** Handles one line: a body line while a message is being sent, otherwise a command. */
  private handleLine(line: string): void {
    if (this.body === null) {
      this.handleCommand(line);
    } else if (line === '.') {
      this.relay.messages.push(this.body.join('\r\n'));
      this.body = null;
      this.socket.write('250 2.0.0 queued\r\n');
    } else {
      this.body.push(line.startsWith('..') ? line.slice(1) : line);
    }
  }

  /** Answers one command; `STARTTLS` swaps in a TLS socket over the same connection. */
  private handleCommand(line: string): void {
    const verb = line.split(' ')[0]?.toUpperCase() ?? '';
    this.relay.commands.push(verb === 'AUTH' ? 'AUTH' : line);
    if (verb === 'STARTTLS') {
      this.upgrade();
    } else if (verb === 'EHLO') {
      const extension = this.isSecure ? 'AUTH PLAIN' : 'STARTTLS';
      this.socket.write(`250-loopback\r\n250 ${extension}\r\n`);
    } else {
      this.reply(verb);
    }
  }

  /** Answers the other commands, and starts a body after `DATA` or ends the connection after `QUIT`. */
  private reply(verb: string): void {
    this.socket.write(`${commandReplies[verb] ?? '250 ok'}\r\n`);
    this.body = verb === 'DATA' ? [] : null;
    if (verb === 'QUIT') {
      this.socket.end();
    }
  }

  /** Replies `220` and carries on over TLS with the test-only certificate. */
  private upgrade(): void {
    this.socket.write('220 2.0.0 ready\r\n');
    this.socket.removeAllListeners('data');
    this.buffer = '';
    this.socket = new TLSSocket(this.socket, {
      isServer: true,
      cert: testOnlySmtpCertificate,
      key: testOnlySmtpPrivateKey,
    });
    this.isSecure = true;
    this.listen();
  }
}

/**
 * Starts an SMTP relay on 127.0.0.1 that offers STARTTLS with the test-only certificate, accepts `AUTH PLAIN` and
 * messages, and answers `QUIT`. For the mail specs only: it checks nothing about the sender.
 *
 * @returns the relay.
 */
export async function startLoopbackSmtpRelay(): Promise<ILoopbackSmtpRelay> {
  const relay: ILoopbackSmtpRelay = {
    port: 0,
    commands: [],
    messages: [],
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
  const server = createServer((socket: Socket) => {
    socket.write('220 loopback ESMTP\r\n');
    new RelayConnection(socket, relay);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  relay.port = (server.address() as AddressInfo).port;
  return relay;
}
