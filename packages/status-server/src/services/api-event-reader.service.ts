import type { IChangeRecord, IDowntime, IIncident, IStatusContentServices } from '@stainlex/status';

import { apiPublicStates } from '../constants/api-incident-states.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IApiIncidentChangeResult } from '../interfaces/i-api-component.js';
import type { IApiIncident } from '../interfaces/i-api-incident.js';
import type { ApiEventMapperService } from './api-event-mapper.service.js';
import { createDeletedSinceRefusal } from './api-refusal.function.js';
import type { TellChoiceService } from './tell-choice.service.js';

/** Reads the incident or the planned downtime that a call names, and answers with it (F50, appendix §D). */
export class ApiEventReaderService {
  /**
   * @param content - reads the page.
   * @param mapper - turns what is read into the answer.
   * @param tells - knows how many people are told.
   */
  constructor(
    private readonly content: IStatusContentServices,
    private readonly mapper: ApiEventMapperService,
    private readonly tells: Pick<TellChoiceService, 'countTold'>,
  ) {}

  /**
   * Reads one that readers can see. A draft is not among them: Statuspage has none, so a script must not come upon one.
   *
   * @param pageId - the page.
   * @param id - the id, as the caller wrote it.
   * @returns the incident or the downtime.
   * @throws {RequestRefusedException} 404 when there is none.
   */
  async requirePublic(pageId: string, id: string): Promise<IIncident | IDowntime> {
    const event = await this.content.events.read(pageId, id);
    if (event === null || !apiPublicStates.includes(event.state)) {
      throw new RequestRefusedException(404);
    }
    return event;
  }

  /**
   * Reads what a call wrote, as the API gives it.
   *
   * @param pageId - the page.
   * @param record - the change. For a repeated call it is the first one, so the answer counts the same people.
   * @returns the incident or the downtime with Statuspage's keys, as it is now, and how many people are told of the change.
   * @throws {RequestRefusedException} 404 when it was deleted since: a repeated `Idempotency-Key` can ask for such a one.
   */
  async readWritten(
    pageId: string,
    { revision, target }: Pick<IChangeRecord, 'revision' | 'target'>,
  ): Promise<IApiIncident & Pick<IApiIncidentChangeResult, 'people_told'>> {
    const event = await this.content.events.read(pageId, target.id);
    if (event === null) {
      throw createDeletedSinceRefusal('incident');
    }
    const [incident, people_told] = await Promise.all([
      this.mapper.mapEvent(pageId, event),
      this.tells.countTold(target.id, revision),
    ]);
    return { ...incident, people_told };
  }
}
