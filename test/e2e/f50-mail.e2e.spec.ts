import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { deliveryRules } from '../../packages/status-server/src/constants/delivery-rules.constant.js';
import { tellWords } from '../../packages/status-server/src/browser/tell-words.js';
import { environment, isCi } from './docs-site-e2e-support.ts';
import type { IArrivedMail } from './f50-mail-provider.ts';
import { backupFolder, MailStage } from './f50-mail-stage.ts';
import { seededPageId } from './f50-page-seed.ts';
import { PublicAddress, S3PageStore } from './f50-page-store.ts';
import { until } from './f50-support.ts';
import { findBrowser, HeadlessBrowser } from './headless-browser.ts';
import { AdminVisitor } from './status-access-visitor.ts';

/**
 * F50, task 1799: emails to subscribers, from the test email to the restore of a backup. The server and each command are real
 * processes of the built command line, the provider is an SMTP server on this machine, and what a person does is done in a browser.
 *
 * Which orders of two senders and of a stop matter is found by the unit tests of the queue in `packages/status-server`.
 */

const browserPath = findBrowser();
const hourMs = 3_600_000;

/** How many people the longest test writes to. */
const crowdSize = 10_000;

/**
 * How many of them get their email in a second. Acceptance 24 of F50 says 10, which takes 17 minutes: `pnpm benchmark:status` runs
 * it like that. A pull request takes 50, a rate that the design names too.
 */
const crowdPerSecond = environment.F50_PACE === 'long' ? 10 : 50;

/** How long the longest test may take: every email, the claims of the killed sender that have to run out, and a slow machine. */
const crowdTimeoutMs = (crowdSize / crowdPerSecond) * 2_000 + 900_000;

/** The three people of the first test. */
const people = {
  /** Wants one component, then everything, and stays. */
  ada: 'markedprivate-ada@example.com',
  /** Leaves by the button of a mail program. */
  ben: 'markedprivate-ben@example.com',
  /** Wants everything, and stays. */
  cleo: 'markedprivate-cleo@example.com',
} as const;

let address: PublicAddress;

/** Counts how often each person got an email. */
function countByPerson(mails: readonly IArrivedMail[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { to } of mails) counts.set(to, (counts.get(to) ?? 0) + 1);
  return counts;
}

/** @returns who got an email, in the order of the alphabet, as often as they got one. */
function listReaders(mails: readonly IArrivedMail[]): string[] {
  return mails.map(({ to }) => to).toSorted();
}

/** @returns the first link of an email to a page of the subscriber port. */
function readLink({ text }: IArrivedMail, page: 'confirm' | 'manage'): string {
  return new RegExp(String.raw`http://\S+/${page}/\S+`, 'u').exec(text)?.[0] ?? '';
}

/** @returns the headers of an email as the mailbox shows them, once a provider has signed some of them. */
function receive({ headerText }: IArrivedMail, signedNames: string): string {
  return [
    'Authentication-Results: mx.example.com; dkim=pass header.d=acme.example header.b=AbCdEf12',
    `DKIM-Signature: v=1; a=rsa-sha256; d=acme.example; s=s1; h=${signedNames}; bh=47DEQ=; b=AbCdEf1234567890==`,
    headerText,
  ].join('\r\n');
}

beforeAll(async () => {
  address = await PublicAddress.open();
});

afterAll(async () => {
  await address.close();
});

describe(
  'the whole life of a subscriber (F50, task 1799)',
  {
    skip: browserPath === null && !isCi,
    timeout: 300_000,
  },
  () => {
    let stage: MailStage;
    let browser: HeadlessBrowser;
    let admin: AdminVisitor;
    let profilePath: string;
    /** The incident of the story. */
    let outageId: string;
    /** The backup from before anybody left. */
    let backupPath: string;
    /** The backup from right before the reminder of planned work. */
    let plannedBackupPath: string;

    /** Signs the owner in, as a person does with the link of the host. */
    async function signIn(): Promise<void> {
      await browser.goTo(await stage.createOwnerLink());
      await browser.evaluate("document.querySelector('.door button').click()");
      await browser.waitFor("location.pathname === '/' && document.readyState === 'complete'");
    }

    /** Signs somebody up on the public page, and opens the link that they get. */
    async function signUp(email: string, component?: string): Promise<void> {
      const taken = stage.provider.takenCount;
      await browser.goTo('about:blank');
      await browser.goTo(`${address.url}/`);
      const visitor = new AdminVisitor(browser, address.url);
      await visitor.fill('.subscribe .button', {
        email,
        ...(component === undefined ? { what: 'all' } : { what: 'some' }),
      });
      await browser.evaluate(`(() => {
      const box = document.querySelector('.subscribe [name=part][value="${component ?? ''}"]');
      if (box !== null) box.checked = true;
      document.querySelector('.subscribe').requestSubmit();
    })()`);
      await browser.waitFor("document.querySelector('#check-mail').checkVisibility()");
      const mail = await stage.waitForMail(email, 'Confirm your status updates', taken);
      await browser.goTo(readLink(mail, 'confirm'));
    }

    function readState(email: string): string | undefined {
      const [row] = stage.page.readRows<{ state: string }>(
        'SELECT state FROM subscriber WHERE address = ?',
        email,
      );
      return row?.state;
    }

    function findNewestBackup(): string {
      const folder = join(stage.page.hostFolder, backupFolder, seededPageId);
      return join(folder, readdirSync(folder).toSorted().at(-1) ?? '');
    }

    /** Gets the newest backup out of the store, as an owner does. The store keeps only the newest one of each hour. */
    function takeNewestBackup(name: string): string {
      const path = join(stage.page.hostFolder, name);
      copyFileSync(findNewestBackup(), path);
      return path;
    }

    function readBodyText(): Promise<string> {
      return browser.evaluate('document.body.innerText');
    }

    beforeAll(async () => {
      if (browserPath === null) throw new Error('no Chrome or Edge on this machine');
      profilePath = mkdtempSync(join(tmpdir(), 'stainlex-status-mail-'));
      browser = await HeadlessBrowser.open(browserPath, profilePath);
      stage = await MailStage.open(address);
      admin = new AdminVisitor(browser, stage.adminUrl);
      await stage.serve();
      await signIn();
    }, 300_000);

    afterAll(async () => {
      await browser.close();
      await stage.close();
      rmSync(profilePath, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    });

    it('offers no sign-up until the signature of a test email covers both headers to leave', async () => {
      const paste = 'form:has([name=action][value=check]) .button';
      expect(await stage.page.fetchText('index.html')).not.toContain('data-status-sign-up');
      await admin.open('/subscribers/test');
      await admin.submit('form:has([name=action][value=send]) .button', {
        address: 'markedprivate-owner@example.com',
      });
      const mail = await stage.waitForMail('markedprivate-owner@example.com', 'Test');

      await admin.submit(paste, { headers: receive(mail, 'from:to:subject:list-unsubscribe') });
      expect(await browser.evaluate("document.querySelector('.message').innerText")).toContain(
        'List-Unsubscribe-Post',
      );
      expect(await stage.page.fetchText('index.html')).not.toContain('data-status-sign-up');

      await admin.submit(paste, {
        headers: receive(mail, 'from:to:subject:list-unsubscribe:list-unsubscribe-post'),
      });
      await until('the page has the form', async () =>
        (await stage.page.fetchText('index.html')).includes('data-status-sign-up'),
      );
    });

    it('signs people up who press the button of the page behind the link', async () => {
      const payments = stage.findComponent('Payments');
      for (const [email, component] of [[people.ada, payments], [people.ben], [people.cleo]]) {
        await signUp(email ?? '', component);
        expect(readState(email ?? '')).toBe('unconfirmed');
        await browser.evaluate("document.querySelector('form .button').click()");
        await browser.waitFor("document.body.innerText.includes('You are signed up')");
        expect(readState(email ?? '')).toBe('active');
      }
    });

    it('tells each of them of an incident and its updates, and only of what they chose', async () => {
      const taken = stage.provider.takenCount;
      const webhooks = stage.findComponent('Webhooks');
      await admin.open('/incidents/new');
      await admin.submit('form[data-incident] .form-send .button', {
        ...{ name: 'Webhooks are late', message: 'We look into it.' },
        [`part-${webhooks}`]: 'major_outage',
      });
      outageId =
        stage.page.readRows<{ id: string }>(
          "SELECT id FROM incident WHERE name = 'Webhooks are late'",
        )[0]?.id ?? '';
      await stage.waitForMail(people.cleo, 'Webhooks are late', taken);
      await stage.waitForQueue();
      expect(listReaders(stage.provider.readMails(taken))).toEqual([people.ben, people.cleo]);

      const updateFrom = stage.provider.takenCount;
      await admin.open(`/incidents/${outageId}`);
      await admin.submit('form[data-incident] .form-send .button', {
        ...{ state: 'identified', message: 'A queue is full.' },
      });
      const update = await stage.waitForMail(people.ben, 'Webhooks are late', updateFrom);
      expect(update.text.indexOf('A queue is full.')).toBeGreaterThan(-1);
      expect(update.text.indexOf('We look into it.')).toBeGreaterThan(
        update.text.indexOf('A queue is full.'),
      );
      await stage.waitForQueue();
      expect(listReaders(stage.provider.readMails(updateFrom))).toEqual([people.ben, people.cleo]);
    });

    it('lets a person change what they get, by the link of an email', async () => {
      const taken = stage.provider.takenCount;
      await stage.write({
        ...{ name: 'Payments are slow', status: 'investigating', body: 'We look into it.' },
        components: { [stage.findComponent('Payments')]: 'degraded_performance' },
      });
      const mail = await stage.waitForMail(people.ada, 'Payments are slow', taken);
      await browser.goTo(readLink(mail, 'manage'));
      const visitor = new AdminVisitor(browser, stage.subscriberUrl);
      await visitor.submit('form.subscribe .button', { what: 'all' });
      expect(await readBodyText()).toContain('Saved.');

      await stage.waitForQueue();
      const updateFrom = stage.provider.takenCount;
      await stage.write({ status: 'monitoring', body: 'The queue is empty again.' }, outageId);
      await stage.waitForMail(people.ada, 'Webhooks are late', updateFrom);
    });

    it('leaves by one POST of a mail program, with no cookie and no redirect', async () => {
      await stage.waitForQueue();
      await stage.run('backup');
      backupPath = takeNewestBackup('before-the-leaving.sqlite');
      const mails = stage.provider.readMails();
      const { headers } = mails.findLast(({ to }) => to === people.ben) ?? { headers: new Map() };
      const leaveUrl = String(headers.get('list-unsubscribe')).slice(1, -1);

      expect((await fetch(leaveUrl)).status).toBe(200);
      expect(readState(people.ben)).toBe('active');

      const answer = await fetch(leaveUrl, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: String(headers.get('list-unsubscribe-post')),
      });
      expect([answer.status, answer.headers.get('Set-Cookie')]).toEqual([200, null]);
      expect(readState(people.ben)).toBeUndefined();
      const notes = join(stage.page.hostFolder, backupFolder, 'leaves', seededPageId);
      // The first note makes the folder.
      await until('the private store has the note', () =>
        Promise.resolve(
          existsSync(notes) && readdirSync(notes, { withFileTypes: true }).length === 1,
        ),
      );
    });

    it('reminds once of planned work, over a restart in the middle', async () => {
      const plannedFrom = stage.provider.takenCount;
      const start = Date.now() + 3 * hourMs;
      const workId = await stage.write({
        ...{ name: 'We move the queue', status: 'scheduled', body: 'Webhooks wait.' },
        scheduled_for: new Date(start).toISOString(),
        scheduled_until: new Date(start + hourMs).toISOString(),
        component_ids: [stage.findComponent('Webhooks')],
      });
      await stage.waitForMail(people.cleo, 'Planned maintenance', plannedFrom);
      await stage.waitForQueue();
      expect(listReaders(stage.provider.readMails(plannedFrom))).toEqual([people.ada, people.cleo]);

      await stage.page.killServer();
      // Two hours pass: the reminder is due 20 seconds from now.
      stage.page.writeRows(
        'UPDATE incident SET scheduledFor = ?1, scheduledUntil = ?1 + 3600000 WHERE id = ?2',
        ...[Date.now() + hourMs + 20_000, workId],
      );
      stage.page.writeRows('UPDATE notice SET createdAt = createdAt - 7200000');
      await stage.run('backup');
      plannedBackupPath = takeNewestBackup('before-the-reminder.sqlite');
      const remindFrom = stage.provider.takenCount;
      await stage.serve();
      await stage.waitForMail(people.cleo, 'Reminder', remindFrom);
      await stage.waitForQueue();

      await stage.page.killServer();
      await stage.serve();
      // The clock works once a minute, and first at the start.
      await pause(70_000);
      expect(listReaders(stage.provider.readMails(remindFrom))).toEqual([people.ada, people.cleo]);
    });

    it('sends no reminder twice after a restore', async () => {
      const taken = stage.provider.takenCount;
      const newestBackup = findNewestBackup();
      await stage.page.killServer();
      await stage.run('restore', plannedBackupPath);
      await stage.serve();
      await signIn();
      await admin.submit('form.panel-footer .button');
      expect(await readBodyText()).not.toContain('This page was restored from a backup');
      // The backup has the planned work, so its switches are as they were.
      expect(
        stage.page.readRows(
          `SELECT stepsJson -> '$.telling' AS telling FROM incident WHERE name = 'We move the queue'`,
        ),
      ).toEqual([{ telling: '{"isReminding":true,"isTellingStart":true,"isTellingEnd":true}' }]);
      // It was due less than 15 minutes ago, and the clock works once a minute.
      await pause(70_000);
      expect(listReaders(stage.provider.readMails(taken))).toEqual([]);
      // The restored server has cleared away no backup.
      expect(existsSync(newestBackup)).toBe(true);
    });

    it('waits while the provider refuses, says so, and loses nobody', async () => {
      const taken = stage.provider.takenCount;
      stage.provider.refuse('454 4.7.0 Throttling failure: Daily message quota exceeded');
      await stage.write({ status: 'identified', body: 'It is the disk.' }, outageId);
      await until('the queue is paused', () =>
        Promise.resolve(
          stage.page.readRows("SELECT 1 FROM mailPause WHERE channel = 'email'").length === 1,
        ),
      );
      await signIn();
      await until('Home says so', async () => {
        await admin.open('/');
        return (await readBodyText()).includes(tellWords.trouble.paused);
      });
      await admin.open('/subscribers');
      expect(await readBodyText()).toContain('Daily message quota exceeded');
      expect(stage.provider.takenCount).toBe(taken);

      stage.provider.takeAgain();
      await stage.waitForQueue();
      const mails = stage.provider.readMails(taken);
      expect(listReaders(mails)).toEqual([people.ada, people.cleo]);
      await admin.open('/subscribers');
      expect(await readBodyText()).not.toContain('Daily message quota exceeded');
    });

    it('sends nothing after a restore until an owner has looked, and never again to who left', async () => {
      const taken = stage.provider.takenCount;
      await stage.page.killServer();
      await stage.run('restore', backupPath);
      await stage.serve();
      expect(readState(people.ben)).toBeUndefined();
      await signIn();
      expect(await readBodyText()).toContain('This page was restored from a backup');
      expect((await stage.call({ body: 'Too early.' }, outageId)).status).toBe(403);

      await admin.submit('form.panel-footer .button');
      expect(await readBodyText()).not.toContain('This page was restored from a backup');
      await stage.write({ status: 'resolved', body: 'It is over.' }, outageId);
      await stage.waitForMail(people.cleo, 'Webhooks are late', taken);
      await stage.waitForQueue();
      const mails = stage.provider.readMails(taken);
      // This backup is from before the planned work, which so comes back from the page with its emails off.
      expect(mails.every(({ subject }) => subject.includes('Webhooks are late'))).toBe(true);
      expect(listReaders(mails)).toEqual([people.ada, people.cleo]);
    });

    it('finds no address in any public file or log line', async () => {
      await stage.expectNoAddress();
    });
  },
);

describe('emails on the worst day (F50, task 1799)', () => {
  let stage: MailStage;

  afterEach(async () => {
    await stage.expectNoAddress();
    await stage.close();
  });

  it('starts the mail of an update within two and a half minutes with the store down', async ({
    annotate,
  }) => {
    stage = await MailStage.open(address, { store: 'an S3 store' });
    stage.passTestEmail();
    stage.addPeople(3);
    await stage.serve();
    const { store } = stage.page;
    if (store instanceof S3PageStore) await store.s3.close();

    const postedAt = performance.now();
    await stage.write({ name: 'All is down', status: 'investigating', body: 'We know.' });
    await until('an email arrives', () => Promise.resolve(stage.provider.takenCount > 0));
    const waitedMs = performance.now() - postedAt;
    await annotate(`the first email came after ${String(Math.round(waitedMs))} ms`);
    expect(waitedMs).toBeLessThan(150_000);
    await stage.waitForQueue();
    expect(countByPerson(stage.provider.readMails()).size).toBe(3);
  }, 400_000);

  it(
    'reaches 10,000 people through a kill',
    async ({ annotate }) => {
      stage = await MailStage.open(address, { perSecond: crowdPerSecond });
      stage.passTestEmail();
      stage.addPeople(crowdSize);
      await stage.serve();
      const startedAt = performance.now();
      await stage.write({ name: 'All is down', status: 'investigating', body: 'We know.' });
      await until(
        'half of them have it',
        () => Promise.resolve(stage.provider.takenCount >= crowdSize / 2),
        crowdTimeoutMs,
      );
      const halfMs = performance.now() - startedAt;
      await stage.page.killServer();
      await stage.serve();
      await stage.waitForQueue(crowdTimeoutMs);

      const mails = stage.provider.readMails();
      const allMs = performance.now() - startedAt;
      await annotate(
        `half of them had it after ${String(Math.round(halfMs))} ms, all after ${String(Math.round(allMs))} ms, ${String(mails.length - crowdSize)} twice`,
      );
      expect(countByPerson(mails).size).toBe(crowdSize);
      expect(mails.length - crowdSize).toBeLessThanOrEqual(5);
      expect(halfMs).toBeGreaterThan((crowdSize / 2 / crowdPerSecond) * 1_000 * 0.95);
    },
    crowdTimeoutMs * 2,
  );

  it('gives the newest text once to whoever an update has not reached yet', async () => {
    const peopleCount = 300;
    stage = await MailStage.open(address);
    stage.passTestEmail();
    stage.addPeople(peopleCount);
    await stage.serve();
    const id = await stage.write({
      ...{ name: 'All is down', status: 'investigating', body: 'The first text.' },
    });
    await until('some have the first', () => Promise.resolve(stage.provider.takenCount >= 50));
    await stage.write({ status: 'identified', body: 'The newest text.' }, id);
    const firstCount = stage.provider.takenCount;
    await until('everybody has the newest', () =>
      Promise.resolve(stage.provider.takenCount >= peopleCount + firstCount),
    );
    await stage.waitForQueue();

    const mails = stage.provider.readMails();
    const newest = mails.filter(({ text }) => text.includes('The newest text.'));
    const older = mails.filter(({ text }) => !text.includes('The newest text.'));
    expect(newest).toHaveLength(peopleCount);
    expect(countByPerson(newest).size).toBe(peopleCount);
    expect(newest.every(({ text }) => text.includes('The first text.'))).toBe(true);
    // The sender looks for a newer one before each batch, and that one is on the page a moment after it was saved.
    const { batchSize } = deliveryRules;
    expect(older.length).toBeLessThanOrEqual(firstCount + 2 * batchSize);
    expect(mails.slice(-older.length).every(({ text }) => text.includes('newest'))).toBe(true);
  }, 300_000);

  it('posts an incident at the first try while 1,000 people sign up in a minute', async ({
    annotate,
  }) => {
    stage = await MailStage.open(address);
    stage.passTestEmail();
    await stage.serve();
    const signUpCount = 1_000;
    const spacingMs = 60_000 / signUpCount;
    const answers: Array<Promise<number>> = [];
    const posts: Array<{ status: number; ms: number }> = [];
    const startedAt = performance.now();
    for (let index = 0; index < signUpCount; index += 1) {
      answers.push(
        fetch(`${stage.subscriberUrl}/subscribe`, {
          method: 'POST',
          redirect: 'manual',
          headers: {
            Origin: address.url,
            'X-Forwarded-For': `10.1.${String(index >> 8)}.${String(index & 255)}`,
          },
          body: new URLSearchParams({
            email: `markedprivate-s${String(index)}@example.com`,
            what: 'all',
          }),
        }).then(({ status }) => status),
      );
      if (index % 200 === 100) {
        const postedAt = performance.now();
        const fields = { status: 'investigating', body: 'We know.' };
        const { status } = await stage.call({ name: `Outage ${String(index)}`, ...fields });
        posts.push({ status, ms: Math.round(performance.now() - postedAt) });
      }
      await pause(Math.max(startedAt + (index + 1) * spacingMs - performance.now(), 0));
    }
    const statuses = await Promise.all(answers);
    await annotate(`posting took ${posts.map(({ ms }) => String(ms)).join(', ')} ms`);
    expect(posts.map(({ status }) => status)).toEqual([201, 201, 201, 201, 201]);
    expect(statuses.filter((status) => status === 303)).toHaveLength(500);
    expect(statuses.filter((status) => status === 429)).toHaveLength(500);
  }, 300_000);
});
