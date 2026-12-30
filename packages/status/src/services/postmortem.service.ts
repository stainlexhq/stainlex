import { withdrawPostmortemAction } from '../constants/withdraw-postmortem-action.constant.js';
import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { ISitePostmortem } from '../interfaces/i-site-postmortem.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import { assertReadersText } from './incident-check.function.js';
import { readPostmortem } from './read-postmortem.function.js';

/**
 * Publishes, corrects and takes back what the team writes about an incident afterwards (F50, design part 2 §7, SP-45).
 *
 * @remarks
 * Only a resolved incident takes one, and readers see it only while the incident is resolved: over one that is open again it
 * would speak of an end that has not come. The text stays, and is back with the next end. Nobody is told by email.
 */
export class PostmortemService {
  /** @param store - reads and writes the page. */
  constructor(private readonly store: IStatusStore) {}

  /**
   * Reads the postmortem of an incident.
   *
   * @param pageId - the page.
   * @param incidentId - the incident.
   * @returns the postmortem, also that of an incident that is open again; `null` when there is none.
   */
  async read(pageId: string, incidentId: string): Promise<ISitePostmortem | null> {
    const row = await readPostmortem(this.store.reader, pageId, incidentId);
    const { text = null, publishedAtMs = null } = row ?? {};
    return text === null || publishedAtMs === null ? null : { text, publishedAtMs };
  }

  /**
   * Puts a postmortem on the page, or another text in the place of the one that is there. The day it came out stays then.
   *
   * @param request - who asks.
   * @param incidentId - the incident.
   * @param text - the whole text, in Markdown.
   * @returns the change as logged, with the old text.
   * @throws {ChangeRefusedException} when the incident is not resolved, or the text is empty or too long.
   * @throws {TargetMissingException} when there is no such incident. Planned downtime takes no postmortem.
   */
  publish(
    { change, seenRevision }: IContentRequest,
    incidentId: string,
    text: string,
  ): Promise<IChangeRecord> {
    return this.store.contentWrites.write({
      seenRevision,
      change: {
        ...change,
        action: 'publishPostmortem',
        target: { kind: ChangeTargetKind.incident, id: incidentId },
        writtenTexts: [{ name: 'postmortem', text }],
      },
      plan: async ({ reader, atMs }) => {
        const present = await readPostmortem(reader, change.pageId, incidentId);
        if (present === null) throw new TargetMissingException(ChangeTargetKind.incident);
        if (present.state !== IncidentState.resolved) {
          throw new ChangeRefusedException(ChangeRefusal.postmortemTooEarly);
        }
        assertReadersText(text);
        return {
          statements: [
            {
              sql: `UPDATE incident SET postmortemText = ?2, postmortemPublishedAt = COALESCE(postmortemPublishedAt, ?3), updatedAt = ?3
  WHERE id = ?1`,
              values: [incidentId, text, atMs],
            },
          ],
          replacedTexts: present.text === null ? [] : [{ name: 'postmortem', text: present.text }],
        };
      },
    });
  }

  /**
   * Takes a postmortem off the page, whatever state the incident is in. The change log keeps the text, for the team alone, and the
   * next pass deletes every public file that has it.
   *
   * @param request - who asks.
   * @param incidentId - the incident.
   * @returns the change as logged, with the text.
   * @throws {ChangeRefusedException} when the incident has none.
   * @throws {TargetMissingException} when there is no such incident.
   */
  withdraw({ change, seenRevision }: IContentRequest, incidentId: string): Promise<IChangeRecord> {
    return this.store.contentWrites.write({
      seenRevision,
      change: {
        ...change,
        action: withdrawPostmortemAction,
        target: { kind: ChangeTargetKind.incident, id: incidentId },
        writtenTexts: [],
      },
      plan: async ({ reader, atMs }) => {
        const present = await readPostmortem(reader, change.pageId, incidentId);
        if (present === null) throw new TargetMissingException(ChangeTargetKind.incident);
        if (present.text === null) {
          throw new ChangeRefusedException(ChangeRefusal.postmortemMissing);
        }
        return {
          statements: [
            {
              sql: 'UPDATE incident SET postmortemText = NULL, postmortemPublishedAt = NULL, updatedAt = ?2 WHERE id = ?1',
              values: [incidentId, atMs],
            },
          ],
          replacedTexts: [{ name: 'postmortem', text: present.text }],
        };
      },
    });
  }
}
