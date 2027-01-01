import type { IAdminHandlerOptions } from '../../packages/status-server/src/interfaces/i-admin-handler-options.js';
import { AdminAccess } from '../../packages/status-server/src/test-support/admin-access.spec-support.js';
import { FeedWorld } from '../../packages/status-server/src/test-support/feed-world.spec-support.js';
import { instatusPerson } from '../../packages/status-server/src/test-support/instatus-people-world.spec-support.js';
import { readInstatusAccount } from '../../packages/status-server/src/test-support/instatus-stand-in.spec-support.js';
import { InstatusWorld } from '../../packages/status-server/src/test-support/instatus-world.spec-support.js';
import type { HeadlessBrowser } from './headless-browser.ts';
import { doorOptions, listDoorStates, listSetUpStates } from './status-access-doors.ts';
import { listDraftStates, listWithdrawnStates } from './status-access-drafts.ts';
import { listImportStates } from './status-access-import.ts';
import { accentColours, StatusAccessPages } from './status-access-pages.ts';
import {
  fillAdmin,
  type IAdminContent,
  type IAdminState,
  listAdminStates,
} from './status-access-screens.ts';
import { StatusAccessSubscribers } from './status-access-subscribers.ts';
import { listUpkeepStates, upkeepOptions } from './status-access-upkeep.ts';
import { AdminVisitor } from './status-access-visitor.ts';
import { serveAdmin, StatusAdminStage } from './status-admin-stage.ts';

/** What a look at the open page finds wrong, as sentences. */
export type AccessLook = () => Promise<readonly string[]>;

/** What was wrong, by the name of the page and its state. */
export type AccessFaults = Record<string, readonly string[]>;

/** The time of the admin's server: the day of the mockups. */
const now = Date.parse('2026-12-29T14:12:30Z');

/** An admin with an incident, a draft and downtime, and its owner. */
interface IFilledAdmin {
  /** The admin. */
  readonly stage: StatusAdminStage;
  /** What is on its page. */
  readonly content: IAdminContent;
  /** The owner, who is signed in. */
  readonly visitor: AdminVisitor;
}

/** Opens the admin with an incident, a draft and downtime, signed in as an owner. */
export async function openFilledAdmin(
  browser: HeadlessBrowser,
  options: Partial<IAdminHandlerOptions> = {},
): Promise<IFilledAdmin> {
  const stage = await StatusAdminStage.open(options);
  const { clock } = stage.screens.access;
  clock.advance(now - clock.now().getTime());
  const content = await fillAdmin(stage);
  await stage.signIn(browser, 'owner');
  const visitor = new AdminVisitor(browser, stage.address);
  return { stage, content, visitor };
}

/** Goes to every page of the status page and its admin, in each state that matters (F50, task 1776). */
export class StatusAccessTour {
  private readonly faults: AccessFaults = {};

  private constructor(
    private readonly browser: HeadlessBrowser,
    private readonly look: AccessLook,
  ) {}

  /** Looks at each public page. */
  static async visitPages(browser: HeadlessBrowser, look: AccessLook): Promise<AccessFaults> {
    const tour = new StatusAccessTour(browser, look);
    const site = await StatusAccessPages.open();
    try {
      for (const { name, path } of site.pages) {
        await browser.goTo('about:blank');
        await browser.goTo(`${site.address}${path}`);
        await tour.note(name);
      }
    } finally {
      await browser.goTo('about:blank');
      await site.close();
    }
    return tour.faults;
  }

  /** Looks at the pages to confirm, change and leave, in our colours and in those of other teams. */
  static async visitSubscribers(browser: HeadlessBrowser, look: AccessLook): Promise<AccessFaults> {
    const tour = new StatusAccessTour(browser, look);
    const site = await StatusAccessSubscribers.open();
    try {
      for (const accentColour of accentColours) {
        await site.setLook(accentColour);
        for (const { name, path } of site.pages) {
          await browser.goTo('about:blank');
          await browser.goTo(`${site.address}${path}`);
          await tour.note(`${name}, ${accentColour ?? 'our colours'}`);
        }
      }
    } finally {
      await browser.goTo('about:blank');
      await site.close();
    }
    return tour.faults;
  }

  /** Looks at each screen of the admin, for somebody who is signed in. */
  static async visitAdmin(browser: HeadlessBrowser, look: AccessLook): Promise<AccessFaults> {
    const tour = new StatusAccessTour(browser, look);
    const { stage, content, visitor } = await openFilledAdmin(browser);
    try {
      await tour.visitStates(listAdminStates(stage, content), visitor);
    } finally {
      await browser.goTo('about:blank');
      await stage.close();
    }
    return tour.faults;
  }

  /** Looks at the API, at conflicts and a restored page, and at what a viewer sees. */
  static async visitUpkeep(browser: HeadlessBrowser, look: AccessLook): Promise<AccessFaults> {
    const tour = new StatusAccessTour(browser, look);
    const { stage, content, visitor } = await openFilledAdmin(browser, upkeepOptions);
    try {
      await tour.visitStates(listUpkeepStates(stage, content), visitor);
    } finally {
      await browser.goTo('about:blank');
      await stage.close();
    }
    return tour.faults;
  }

  /** Looks at the sign-in, the set-up and the pages that say no. */
  static async visitDoors(browser: HeadlessBrowser, look: AccessLook): Promise<AccessFaults> {
    const tour = new StatusAccessTour(browser, look);
    const stage = await StatusAdminStage.open(doorOptions);
    const access = await AdminAccess.open();
    const emptyAdmin = await serveAdmin(access);
    try {
      const { access: filledAccess } = stage.screens;
      const visitor = new AdminVisitor(browser, stage.address);
      await tour.visitStates(listDoorStates(filledAccess), visitor);
      const owner = new AdminVisitor(browser, emptyAdmin.address);
      await tour.visitStates(listSetUpStates(access), owner);
    } finally {
      await browser.goTo('about:blank');
      await emptyAdmin.close();
      await access.close();
      await stage.close();
    }
    return tour.faults;
  }

  /** Looks at what the monitor's own drafts add to the screens. */
  static async visitDrafts(browser: HeadlessBrowser, look: AccessLook): Promise<AccessFaults> {
    const tour = new StatusAccessTour(browser, look);
    for (const listStates of [listDraftStates, listWithdrawnStates]) {
      const world = await FeedWorld.open();
      const admin = await serveAdmin(world.screens.access);
      try {
        await tour.visitStates(listStates(world), new AdminVisitor(browser, admin.address));
      } finally {
        await browser.goTo('about:blank');
        await admin.close();
        await world.close();
      }
    }
    return tour.faults;
  }

  /** Looks at an import from Instatus, from the choice of the service to the report. */
  static async visitImport(browser: HeadlessBrowser, look: AccessLook): Promise<AccessFaults> {
    const tour = new StatusAccessTour(browser, look);
    const people = [{ ...instatusPerson('ada') }];
    const world = await InstatusWorld.open({ ...readInstatusAccount(), people });
    const admin = await serveAdmin(world.access);
    try {
      await tour.visitStates(listImportStates(world), new AdminVisitor(browser, admin.address));
    } finally {
      await browser.goTo('about:blank');
      await admin.close();
      await world.close();
    }
    return tour.faults;
  }

  private async visitStates(states: readonly IAdminState[], visitor: AdminVisitor): Promise<void> {
    for (const { name, visit } of states) {
      await visit(visitor);
      await this.note(name);
    }
  }

  private async note(name: string): Promise<void> {
    const found = await this.look();
    if (found.length > 0) {
      this.faults[name] = found;
    }
  }
}
