import { createSocket, type Socket } from 'node:dgram';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NodeDnsLookup } from './node.dns-lookup.js';

const types = { A: 1, NS: 2, TXT: 16, AAAA: 28 } as const;

/** What the DNS server of the test answers: a code of its own, or the data of the records. */
type Answer = number | readonly Buffer[];

let socket: Socket;
let answers: Map<string, Answer>;
let lookup: NodeDnsLookup;

/** Writes a name as the DNS does, each label after its length. */
function encodeName(name: string): Buffer {
  const labels = name.split('.').map((label) => {
    return Buffer.concat([Buffer.from([label.length]), Buffer.from(label)]);
  });
  return Buffer.concat([...labels, Buffer.from([0])]);
}

/** Reads the name of a question, and where it ends. */
function readName(message: Buffer): [string, number] {
  const labels: string[] = [];
  let at = 12;
  for (let length = message.readUInt8(at); length > 0; length = message.readUInt8(at)) {
    labels.push(message.toString('latin1', at + 1, at + 1 + length));
    at += length + 1;
  }
  return [labels.join('.'), at + 1];
}

/** Builds the answer to a question; a name that is not known does not exist. */
function buildReply(message: Buffer): Buffer {
  const [name, end] = readName(message);
  const type = message.readUInt16BE(end);
  const answer = answers.get(`${name.toLowerCase()} ${String(type)}`) ?? 3;
  const records = typeof answer === 'number' ? [] : answer;
  const header = Buffer.alloc(12);
  message.copy(header, 0, 0, 2);
  header.writeUInt16BE(0x8180 + (typeof answer === 'number' ? answer : 0), 2);
  header.writeUInt16BE(1, 4);
  header.writeUInt16BE(records.length, 6);
  const question = message.subarray(12, end + 4);
  const body = records.map((data) => {
    const start = Buffer.alloc(12);
    // A pointer to the name of the question.
    start.writeUInt16BE(0xc00c, 0);
    start.writeUInt16BE(type, 2);
    start.writeUInt16BE(1, 4);
    start.writeUInt32BE(60, 6);
    start.writeUInt16BE(data.length, 10);
    return Buffer.concat([start, data]);
  });
  return Buffer.concat([header, question, ...body]);
}

beforeEach(async () => {
  answers = new Map();
  socket = createSocket('udp4');
  socket.on('message', (message, { address, port }) => {
    socket.send(buildReply(message), port, address);
  });
  await new Promise<void>((resolve) => {
    socket.bind(0, '127.0.0.1', resolve);
  });
  lookup = new NodeDnsLookup([`127.0.0.1:${String(socket.address().port)}`]);
});

afterEach(async () => {
  await new Promise<void>((resolve) => {
    socket.close(resolve);
  });
});

describe('NodeDnsLookup (F50, task 1774)', () => {
  it('reads name servers, addresses of both kinds and texts', async () => {
    answers.set(`example.com ${String(types.NS)}`, [encodeName('ns1.example.net')]);
    answers.set(`example.com ${String(types.A)}`, [Buffer.from([192, 0, 2, 7])]);
    answers.set(`example.com ${String(types.AAAA)}`, [
      Buffer.from('20010db8000000000000000000000001', 'hex'),
    ]);
    const parts = ['v=spf1 ', '-all'].map((part) =>
      Buffer.concat([Buffer.from([part.length]), Buffer.from(part)]),
    );
    answers.set(`example.com ${String(types.TXT)}`, [Buffer.concat(parts)]);

    await expect(lookup.readNameServers('example.com')).resolves.toEqual(['ns1.example.net']);
    await expect(lookup.readAddresses('example.com')).resolves.toEqual([
      '192.0.2.7',
      '2001:db8::1',
    ]);
    await expect(lookup.readTextRecords('example.com')).resolves.toEqual(['v=spf1 -all']);
  });

  it('gives nothing for a name that is not there or has no such record', async () => {
    answers.set(`api.example.com ${String(types.NS)}`, []);

    await expect(lookup.readNameServers('api.example.com')).resolves.toEqual([]);
    await expect(lookup.readAddresses('no.example.com')).resolves.toEqual([]);
  });

  it('rejects when the server fails', async () => {
    const serverFailure = 2;
    answers.set(`example.com ${String(types.NS)}`, serverFailure);

    await expect(lookup.readNameServers('example.com')).rejects.toThrow('ESERVFAIL');
  });
});
