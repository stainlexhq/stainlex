import {
  ChangeTargetKind,
  createStatusId,
  type IChangeActor,
  type IStatusStore,
  type ISubscriberConsent,
  labelComponents,
  SubscriberChannel,
} from '@stainlex/status';
import type { IRandom } from '@stainlex/writer-kit';

import { subscriberActions } from '../constants/subscriber-actions.constant.js';
import type { IComponentNameRow, INamedRow } from '../interfaces/i-named-row.js';
import type {
  IExportedSubscriber,
  ISubscriberListExport,
} from '../interfaces/i-subscriber-list-export.js';
import { writeCsv } from './csv.function.js';
import { readPage } from './read-page.function.js';

/** A subscriber as the database has them. */
interface IExportedRow extends Pick<IExportedSubscriber, 'address' | 'channel' | 'id' | 'state'> {
  isWholePage: 0 | 1;
  createdAt: number;
  confirmedAt: number | null;
  quarantinedAt: number | null;
  consentJson: string;
  /** The ids of the components they chose, as the text of a JSON array in the order of the page. */
  componentIdsJson: string;
}

/**
 * The columns of the CSV file. The first four are those of an import (F50, design part 3 §13), so that a list can move to
 * another page of ours. `whole_page` tells whoever hears of everything from whoever has nothing left of what they chose: both have no
 * `components`.
 */
const csvColumns = [
  ...['email', 'components', 'confirmed_at', 'consent_source'],
  ...['consent_text', 'state', 'channel', 'other_address', 'signed_up_at', 'whole_page'],
];

/** @returns a time in ISO 8601; `null` for none. */
function toIsoTime(atMs: number | null): string | null {
  return atMs === null ? null : new Date(atMs).toISOString();
}

/**
 * Writes the files with every subscriber (F50, SP-88): for an owner on the screen, and for `status subscribers export`.
 *
 * @remarks
 * Each time is in the change log before anybody gets the file: who, when and how many, and nobody's address.
 */
export class SubscriberExportService {
  /**
   * @param store - reads the subscribers, and keeps the change log.
   * @param random - for the id of the line in the log: each download is one of its own, also from one form.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly random: IRandom,
  ) {}

  /**
   * Writes everybody into a CSV file.
   *
   * @param actor - who gets it.
   * @returns the file. `components` is empty for the whole page, which `whole_page` says, and has the names with `; ` between them otherwise. An
   *   address that is not for email stands in `other_address`.
   */
  async exportCsv(actor: IChangeActor): Promise<string> {
    const { subscribers } = await this.exportAll(actor);
    return writeCsv(csvColumns, subscribers.map(toCells));
  }

  /**
   * Collects everybody.
   *
   * @param actor - who gets it.
   * @returns everybody, with all that is kept but the token of their links and the hash of their address.
   */
  async exportAll(actor: IChangeActor): Promise<ISubscriberListExport> {
    const { reader } = this.store;
    const [rows, components, groups] = await Promise.all([
      reader.readAll<IExportedRow>({
        sql: `SELECT id, channel, address, state, isWholePage, createdAt, confirmedAt, quarantinedAt, consentJson,
            (SELECT json_group_array(componentId) FROM (SELECT componentId FROM subscriberComponent
              JOIN component ON component.id = componentId WHERE subscriberId = subscriber.id
              ORDER BY position, componentId)) AS componentIdsJson
          FROM subscriber ORDER BY createdAt, id`,
        values: [],
      }),
      reader.readAll<IComponentNameRow>({
        sql: 'SELECT id, name, groupId FROM component ORDER BY position, id',
        values: [],
      }),
      reader.readAll<INamedRow>({ sql: 'SELECT id, name FROM componentGroup', values: [] }),
    ]);
    const labels = labelComponents(components, groups);
    await this.note(actor, rows.length);
    return { subscribers: rows.map((row) => toExported(row, labels)) };
  }

  /** Writes into the change log that somebody gets the list. Before the set-up there is no page, and nobody in the list. */
  private async note(actor: IChangeActor, count: number): Promise<void> {
    const page = await readPage(this.store.reader);
    if (page === null) return;
    await this.store.outsideWrites.writeLogged(
      {
        ...{ id: createStatusId(this.random), pageId: page.id, actor },
        ...{
          action: subscriberActions.export,
          writtenTexts: [{ name: 'count', text: String(count) }],
        },
        target: { kind: ChangeTargetKind.subscriber, id: page.id },
      },
      [],
    );
  }
}

/** @returns a subscriber as the files have them. */
function toExported(row: IExportedRow, labels: ReadonlyMap<string, string>): IExportedSubscriber {
  const { address, channel, id, state } = row;
  const consent = JSON.parse(row.consentJson) as ISubscriberConsent;
  const componentIds = JSON.parse(row.componentIdsJson) as string[];
  return {
    ...{ id, channel, address, state, isWholePage: row.isWholePage === 1, componentIds },
    components: componentIds.map((componentId) => labels.get(componentId) ?? componentId),
    signedUpAt: new Date(row.createdAt).toISOString(),
    confirmedAt: toIsoTime(row.confirmedAt),
    refusedSince: toIsoTime(row.quarantinedAt),
    agreed: { ...consent, at: new Date(consent.at).toISOString() },
  };
}

/** @returns the cells of a subscriber, in the order of {@link csvColumns}. */
function toCells(subscriber: IExportedSubscriber): string[] {
  const { address, agreed, channel, components, confirmedAt, signedUpAt, state } = subscriber;
  const isEmail = channel === SubscriberChannel.email;
  return [
    ...[isEmail ? address : '', components.join('; '), confirmedAt ?? '', agreed.source],
    ...[agreed.text, state, channel, isEmail ? '' : address, signedUpAt],
    subscriber.isWholePage ? 'yes' : 'no',
  ];
}
