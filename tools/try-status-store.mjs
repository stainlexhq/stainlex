#!/usr/bin/env node
// Tries whether a real store keeps the promises on which publishing a status page rests (F50, task 1778). `status init`
// tries one write after another; this lets many writers meet at the same moment, which no test on one machine can show:
//
//   1. of 20 writers that create the same file at once, one wins;
//   2. of 20 writers that replace the same version of a file at once, one wins, and its text is what is read then;
//   3. a file is in the list, and gone from the list, right after the answer to its write and its deletion.
//
// It does each ten times, with the S3 client of stainlex, in a folder of its own that it deletes again. It costs about
// 500 calls. No line has a key in it.
//
// Usage, after `pnpm build`, with the variables of the store set (STAINLEX_STATUS_S3_ENDPOINT, _ACCESS_KEY_ID,
// _SECRET_ACCESS_KEY): node tools/try-status-store.mjs <bucket>
// Exit code: 0 when the store keeps all three, 1 when it does not or cannot be used, 2 without a bucket.

import { randomUUID } from 'node:crypto';
import process from 'node:process';
import {
  LazyAwsSdkS3ObjectClient,
  s3StoreVariables,
} from '../packages/monitor-runners/dist/index.js';

const writerCount = 20;
const rounds = 10;

const bucket = process.argv[2];
if (bucket === undefined) {
  console.error('Usage: node tools/try-status-store.mjs <bucket>');
  process.exit(2);
}

const store = new LazyAwsSdkS3ObjectClient({ read: () => process.env }, s3StoreVariables.page);
const folder = `try-${randomUUID()}/`;
const type = { contentType: 'text/plain' };
const encode = (text) => new TextEncoder().encode(text);

/** Lets all writers write one file at once. @returns the texts of those that the store says have won. */
async function race(key, condition) {
  const texts = Array.from({ length: writerCount }, (_, index) => `writer ${String(index)}`);
  const etags = await Promise.all(
    texts.map((text) => store.writeObject(bucket, key, encode(text), { ...type, ...condition })),
  );
  return texts.filter((_, index) => etags[index] !== null);
}

/** Whether exactly one writer has won, and its text is what the store has. */
async function hasOneWinner(key, winners) {
  const { text } = (await store.readObject(bucket, key)) ?? {};
  return winners.length === 1 && winners[0] === text;
}

/** One round. @returns whether each of the three promises was kept. */
async function tryOnce(round) {
  const key = `${folder}${String(round)}`;
  const isCreatedOnce = await hasOneWinner(key, await race(key, { ifNoneMatch: '*' }));
  const { etag } = await store.readObject(bucket, key);
  const isReplacedOnce = await hasOneWinner(key, await race(key, { ifMatch: etag }));
  const isListed = (await store.listKeys(bucket, folder)).includes(key);
  await store.deleteObject(bucket, key);
  const isGone = !(await store.listKeys(bucket, folder)).includes(key);
  return [isCreatedOnce, isReplacedOnce, isListed && isGone];
}

const promises = [
  `Of ${String(writerCount)} writers that create one file at once, one wins`,
  `Of ${String(writerCount)} writers that replace one version at once, one wins`,
  'A list knows a write and a deletion at once',
];
const kept = [0, 0, 0];
const startedAt = Date.now();
try {
  for (let round = 0; round < rounds; round++) {
    for (const [index, isKept] of (await tryOnce(round)).entries()) kept[index] += Number(isKept);
  }
} catch (error) {
  console.error(`The store cannot be used: ${error instanceof Error ? error.message : 'unknown'}`);
  process.exitCode = 1;
} finally {
  const left = await store.listKeys(bucket, folder).catch(() => []);
  await Promise.all(left.map((key) => store.deleteObject(bucket, key)));
}
if (process.exitCode !== 1) {
  for (const [index, promise] of promises.entries()) {
    const isKept = kept[index] === rounds;
    console.log(
      `${isKept ? 'ok    ' : 'FAILED'}  ${promise}: ${String(kept[index])} of ${String(rounds)}`,
    );
    if (!isKept) process.exitCode = 1;
  }
  console.log(
    `${String(Math.round((Date.now() - startedAt) / 1000))} seconds. The folder ${folder} is deleted.`,
  );
}
