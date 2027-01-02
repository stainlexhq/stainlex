import type { IClock } from '@stainlex/writer-kit';

import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import type { IEmergencyRequest } from '../interfaces/i-emergency-request.js';
import type { IPublishOutcome } from '../interfaces/i-publish-outcome.js';
import type { IStorePublishOutcome } from '../interfaces/i-store-publish-outcome.js';
import type { ISiteDocumentSource } from '../interfaces/i-site-document-source.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { PublishStage } from '../enums/publish-stage.enum.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import type { EmergencyPublishService } from '../services/emergency-publish.service.js';
import { resolvePublishHeaders } from '../services/publish-headers.function.js';
import type { PublishPassService } from '../services/publish-pass.service.js';
import type { RestoreCatchUpService } from '../services/restore-catch-up.service.js';
import { createStatusContentServices } from '../status-content.module.js';
import { createEmergencyPublisher } from '../status-emergency.module.js';
import { createPublishPass, createStorePublish } from '../status-publish.module.js';
import { createRestoreCatchUp } from '../status-restore.module.js';
import { createStatusStore } from '../status-store.module.js';
import {
  emergencyValidators,
  type IAdminPage,
  openAdminPage,
} from './emergency-page.spec-support.js';
import { InMemoryPublishTarget } from './in-memory-publish-target.spec-support.js';
import { ProcessSwitch } from './process-switch.spec-support.js';
import { readManifest, requireText, toBody } from './publish-pass-fixture.spec-support.js';
import { CountingRandom } from './status-store-fixture.spec-support.js';

/** What the database notes of one file. */
export interface IEntryNote {
  id: string;
  state: string;
  reason: string | null;
}

/** The part of a server that publishes. */
interface IPublishingServer {
  /** @returns how the pass ended; `null` when an owner must look at the restored page first. */
  publish(): Promise<IPublishOutcome | null>;
}

/** Draws a front page and a page for each incident, with all the model says of them. */
const plainDocumentSource: ISiteDocumentSource = {
  createDocuments: (model) =>
    Promise.resolve([
      ...model.events.map((event) => ({
        ...{ key: `incidents/${event.id}`, stage: PublishStage.pages },
        body: toBody(JSON.stringify(event)),
      })),
      { key: 'index.html', stage: PublishStage.front, body: toBody(JSON.stringify(model)) },
    ]),
  createOldDocuments: () => Promise.resolve([]),
};

/** A page with its admin, its public store, and people with laptops who have the store's key. */
export class IntakeWorld {
  /** Gives each process ids of its own. */
  private processCount = 0;

  private constructor(
    readonly page: IAdminPage,
    readonly target: InMemoryPublishTarget,
  ) {}

  /** Opens a page with three components, and publishes it. */
  static async open(database: IStatusDatabase): Promise<IntakeWorld> {
    const page = await openAdminPage(database);
    const world = new IntakeWorld(page, new InMemoryPublishTarget(page.clock));
    await world.publish();
    world.wait(60_000);
    return world;
  }

  /** Lets time pass. */
  wait(durationMs: number): void {
    this.page.clock.nowMs += durationMs;
  }

  /** Opens the same page over an older copy of its database; the public store stays as it is. */
  openCopy(database: IStatusDatabase): IntakeWorld {
    const { clock } = this.page;
    const parts = { clock, random: this.createRandom() };
    const store = createStatusStore(database, parts);
    const services = createStatusContentServices(store, parts);
    const world = new IntakeWorld({ clock, database, services, store }, this.target);
    world.processCount = this.processCount + 1000;
    return world;
  }

  /** Opens the same page over a backup that `status restore` has put in place, with its mark. */
  async restore(database: IStatusDatabase): Promise<IntakeWorld> {
    const world = this.openCopy(database);
    const { nowMs } = this.page.clock;
    await database.writeBatch([
      {
        sql: `INSERT INTO change (id, pageId, guard, at, actorKind, action, targetKind, targetId, detailJson)
  VALUES ('restore ' || ?1, 'page', 1, ?1, 'host', 'restore', 'page', 'page', '{"revision":null}')`,
        values: [nowMs],
      },
      {
        sql: 'UPDATE publication SET restoredAt = ?1, takenInAt = NULL, takenBackChangeMark = NULL, ownAfterRevision = NULL, behindSince = NULL',
        values: [nowMs],
      },
    ]);
    return world;
  }

  /** Makes a process of the admin that does what the publishing part of its tick does. */
  buildServer(
    processSwitch = new ProcessSwitch(),
    publicStore: IPublishTarget = this.target,
  ): IPublishingServer {
    const parts = { clock: this.page.clock, random: this.createRandom() };
    const store = createStatusStore(processSwitch.wrapDatabase(this.page.database), parts);
    const target = processSwitch.wrapTarget(publicStore);
    const { emergencyFile: isEmergencyFile, siteModel: isSiteModel } = emergencyValidators;
    const catchUp = createRestoreCatchUp({ store, target, isSiteModel, isEmergencyFile }, parts);
    const pass = this.buildPass(processSwitch, publicStore);
    return {
      publish: async (): Promise<IPublishOutcome | null> =>
        (await catchUp.prepare('page')) ? pass.publish() : null,
    };
  }

  /** Makes what tells Home what an owner has to look at. */
  createCatchUp(): RestoreCatchUpService {
    const { emergencyFile: isEmergencyFile, siteModel: isSiteModel } = emergencyValidators;
    return createRestoreCatchUp(
      { store: this.page.store, target: this.target, isSiteModel, isEmergencyFile },
      { clock: this.page.clock, random: this.createRandom() },
    );
  }

  /** Makes a process of the admin that can run a pass, and dies where the switch says. */
  buildPass(
    processSwitch = new ProcessSwitch(),
    publicStore: IPublishTarget = this.target,
  ): PublishPassService {
    const parts = { clock: this.page.clock, random: this.createRandom() };
    const store = createStatusStore(processSwitch.wrapDatabase(this.page.database), parts);
    const settings = {
      pageId: 'page',
      publicUrl: 'https://status.example.com',
      generator: '9.9.9',
    };
    return createPublishPass(
      {
        ...{ store, settings, target: processSwitch.wrapTarget(publicStore) },
        isEmergencyFile: emergencyValidators.emergencyFile,
      },
      plainDocumentSource,
      parts,
    );
  }

  /** Runs a pass of the admin, in a new process. */
  publish(): Promise<IPublishOutcome> {
    return this.buildPass().publish();
  }

  /** Publishes to another store from the database, as `publish --to` does. */
  moveTo(
    target: IPublishTarget,
    isDryRun: boolean,
    isOlderAllowed = false,
  ): Promise<IStorePublishOutcome> {
    const parts = { clock: this.page.clock, random: this.createRandom() };
    return createStorePublish(plainDocumentSource, parts).publish({
      ...{ store: this.page.store, target, isDryRun, isOlderAllowed },
      settings: { publicUrl: 'https://status.example.com', generator: '9.9.9' },
      source: {
        address: 'https://status.example.com',
        readBytes: (key) => this.target.readBytes(key),
      },
      oldStore: {
        address: 's3://larkmoor-page',
        list: (prefix) => this.target.list(prefix),
        readBytes: (key) => this.target.readBytes(key),
      },
      isEmergencyFile: emergencyValidators.emergencyFile,
    });
  }

  /** Makes one command on a laptop. */
  createLaptop(
    target: IPublishTarget = this.target,
    clock: IClock = this.page.clock,
  ): EmergencyPublishService {
    return createEmergencyPublisher(
      {
        ...{ target, validators: emergencyValidators },
        settings: { generator: '9.9.9', commandArguments: [], publishArguments: [] },
      },
      plainDocumentSource,
      { clock, random: this.createRandom() },
    );
  }

  /** Changes the page from a laptop, whose clock may be wrong. */
  async write(request: IEmergencyRequest, clockErrorMs = 0): Promise<EmergencyFile> {
    const clock = { now: (): Date => new Date(this.page.clock.nowMs + clockErrorMs) };
    const { failure, file } = await this.createLaptop(this.target, clock).write(request);
    if (failure !== null) throw failure;
    return file;
  }

  /** Puts a file into the store, as a command that died right after it. */
  async putFile(
    file: EmergencyFile | string,
    id: string,
    target: IPublishTarget = this.target,
  ): Promise<void> {
    const text = typeof file === 'string' ? file : JSON.stringify(file);
    const key = `emergency/${id}.json`;
    await target.write(key, toBody(text), resolvePublishHeaders(key));
  }

  /** Reads the model that is live. */
  async readModel(target: IPublishTarget = this.target): Promise<ISiteModel> {
    const { site } = await readManifest(target);
    return JSON.parse(await requireText(target, `site/${site}.json`)) as ISiteModel;
  }

  /** Lists the ids of the files in `emergency/`. */
  async listFileIds(): Promise<string[]> {
    const files = await this.target.list('emergency/');
    return files.map(({ key }) => key.slice('emergency/'.length, -'.json'.length));
  }

  /** Reads what the database notes of the files, by their ids. */
  readEntries(): Promise<IEntryNote[]> {
    return this.page.store.reader.readAll<IEntryNote>({
      sql: 'SELECT id, state, reason FROM emergencyEntry ORDER BY id',
      values: [],
    });
  }

  private createRandom(): CountingRandom {
    this.processCount += 1;
    return new CountingRandom(10_007 * this.processCount);
  }
}
