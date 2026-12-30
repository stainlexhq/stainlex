import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { PublishStage } from '../enums/publish-stage.enum.js';
import type { ILiveDocument } from '../interfaces/i-live-document.js';
import type { IPublishDocument } from '../interfaces/i-publish-document.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { ISiteDocumentSource } from '../interfaces/i-site-document-source.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import { PageScriptService } from '../services/page-script.service.js';
import type { PublishPassService } from '../services/publish-pass.service.js';
import { SchemaStepService } from '../services/schema-step.service.js';
import { SiteDocumentService } from '../services/site-document.service.js';
import { createStatusPageServices } from '../status-page.module.js';
import { createPublishPass } from '../status-publish.module.js';
import { createStatusStore } from '../status-store.module.js';
import { emergencyValidators } from './emergency-page.spec-support.js';
import {
  fillFullDatabase,
  fullDatabasePageId,
  fullDatabaseTimes,
} from './full-database.spec-support.js';
import { ProcessSwitch } from './process-switch.spec-support.js';
import type { IPublishTargetRig } from './publish-target-contract.spec-support.js';
import {
  CountingRandom,
  describeChange,
  SettableClock,
} from './status-store-fixture.spec-support.js';

/** When the clock of a test starts: three minutes after the newest update of the full database. */
const openedAtMs = fullDatabaseTimes.updateAt + 180_000;

/** The highest serial number of the page before a test publishes it: that of a pass one second earlier. */
export const serialBefore = openedAtMs / 1000 - 1;

/** One page with its database and its store, on which a test runs passes. */
export interface IPublishRig {
  /** The database. */
  database: IStatusDatabase;
  /** The database's services. */
  store: IStatusStore;
  /** The public store. */
  target: IPublishTarget;
  /** The clock of every pass. */
  clock: SettableClock;
  /** Draws the files: the small page of the tests, or the real one. */
  documentSource: ISiteDocumentSource;
  /** The version of stainlex. */
  generator: string;
}

/** Opens a page for one test. */
export type OpenRig = () => Promise<IPublishRig>;

/** How a spec gives the tests of the pass their stores; the spec closes and deletes the databases itself. */
export interface IPublishRigSources {
  /** Opens a new database without a table. */
  openDatabase: () => Promise<IStatusDatabase>;
  /** Opens a new, empty public store. */
  openTarget: () => Promise<IPublishTargetRig>;
}

/** @returns a text as a file's bytes. */
export function toBody(text: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(text);
}

/** Draws a small page with a file of every kind: an asset, pages that carry the serial number, and one that never does. */
const testDocumentSource: ISiteDocumentSource = {
  createDocuments: (model: ISiteModel): Promise<IPublishDocument[]> => {
    const { events, page, serial } = model;
    const { assets, front, pages } = PublishStage;
    const styleKey = `assets/${page.accentColour?.slice(1) ?? 'none'}.css`;
    const pastNames = events.filter(({ resolvedAtMs }) => resolvedAtMs !== null);
    return Promise.resolve([
      { key: 'index.html', stage: front, body: toBody(`${styleKey} ${JSON.stringify(model)}`) },
      { key: 'api/v2/summary.json', stage: front, body: toBody(JSON.stringify(events)) },
      { key: 'history', stage: pages, body: toBody(`${styleKey} ${String(serial)}`) },
      { key: 'history/2026-11', stage: pages, body: toBody(JSON.stringify(pastNames)) },
      { key: styleKey, stage: assets, body: toBody(`a { color: ${page.accentColour ?? ''} }`) },
    ]);
  },
  createOldDocuments: () => Promise.resolve([]),
};

/** Fills a database with the full page, whose last pass had the number {@link serialBefore}. */
export async function openPublishRig(
  database: IStatusDatabase,
  target: IPublishTarget,
): Promise<IPublishRig> {
  const clock = new SettableClock();
  clock.nowMs = openedAtMs;
  await new SchemaStepService(database, clock).applyPendingSteps();
  await fillFullDatabase(database);
  const store = createStatusStore(database, { clock, random: new CountingRandom() });
  await setLastSerial(store, serialBefore);
  return {
    ...{ database, store, target, clock },
    ...{ documentSource: testDocumentSource, generator: '9.9.9' },
  };
}

/** Sets the highest serial number, as after a pass that got to its end. */
export async function setLastSerial(
  { outsideWrites }: IStatusStore,
  serial: number,
): Promise<void> {
  await outsideWrites.write([
    { sql: 'UPDATE publication SET serial = ?1, passStartedAt = NULL', values: [serial] },
  ]);
}

/** Makes a process that can run a pass, and dies where the switch says. */
export function buildPass(
  { clock, database, documentSource, generator, target }: IPublishRig,
  processSwitch = new ProcessSwitch(),
): PublishPassService {
  const parts = { clock, random: new CountingRandom() };
  return createPublishPass(
    {
      store: createStatusStore(processSwitch.wrapDatabase(database), parts),
      target: processSwitch.wrapTarget(target),
      isEmergencyFile: emergencyValidators.emergencyFile,
      settings: {
        pageId: fullDatabasePageId,
        publicUrl: 'https://status.example.com',
        generator,
      },
    },
    documentSource,
    parts,
  );
}

/** Changes the page's content through a content write. */
export async function changePage(
  { store }: IPublishRig,
  id: string,
  statement: IStatusStatement,
  target = { kind: ChangeTargetKind.page, id: fullDatabasePageId },
): Promise<void> {
  await store.contentWrites.write({
    change: describeChange(id, { pageId: fullDatabasePageId, target }),
    seenRevision: null,
    plan: () => Promise.resolve({ statements: [statement], replacedTexts: [] }),
  });
}

/** Gives an incident another name, as a change to the incident. */
export function changeIncident(rig: IPublishRig, id: string, name: string): Promise<void> {
  const target = { kind: ChangeTargetKind.incident, id };
  return changePage(rig, `${id} ${name}`, renameIncident(id, name), target);
}

/** Deletes an incident, as `IncidentService` does. */
export function deleteIncident(rig: IPublishRig, id: string): Promise<void> {
  const statement = { sql: 'DELETE FROM incident WHERE id = ?1', values: [id] };
  // `publish.json` names the change, whose real id says nothing of the incident.
  const changeId = `${[...id].reverse().join('')} deleted`;
  return changePage(rig, changeId, statement, { kind: ChangeTargetKind.incident, id });
}

/** @returns what draws the real page. */
export function createRealDocumentSource(): ISiteDocumentSource {
  return new SiteDocumentService(createStatusPageServices(), new PageScriptService());
}

/** @returns the statement that gives an incident another name. */
export function renameIncident(id: string, name: string): IStatusStatement {
  return { sql: 'UPDATE incident SET name = ?2 WHERE id = ?1', values: [id, name] };
}

/** Changes something in every kind of file of the test's page: the asset, the past page and the front page. */
export async function changeEverything(rig: IPublishRig): Promise<void> {
  await changePage(rig, 'colour', {
    sql: "UPDATE page SET settingsJson = json_set(settingsJson, '$.accentColour', '#123456') WHERE id = ?1",
    values: [fullDatabasePageId],
  });
  await changePage(rig, 'past', renameIncident('slowreports1', 'Reports were slow'));
}

/** Reads the text of a file that must be there. */
export async function requireText(target: IPublishTarget, key: string): Promise<string> {
  const file = await target.read(key);
  if (file === null) throw new Error(`The store has no ${key}.`);
  return file.text;
}

/** Reads `live.json`. */
export async function readLive(target: IPublishTarget): Promise<ILiveDocument> {
  return JSON.parse(await requireText(target, 'live.json')) as ILiveDocument;
}

/** Reads `publish.json`. */
export async function readManifest(target: IPublishTarget): Promise<IPublishManifest> {
  return JSON.parse(await requireText(target, 'publish.json')) as IPublishManifest;
}

/** Reads the model the test's front page was drawn from; `null` without a front page. */
export async function readFrontModel(target: IPublishTarget): Promise<ISiteModel | null> {
  const text = (await target.read('index.html'))?.text;
  return text === undefined ? null : (JSON.parse(text.slice(text.indexOf(' ') + 1)) as ISiteModel);
}

/** Reads every file whose key passes, by its key. */
export async function readFiles(
  target: IPublishTarget,
  isWanted: (key: string) => boolean = () => true,
): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const { key } of await target.list('')) {
    if (isWanted(key)) files.set(key, await requireText(target, key));
  }
  return files;
}
