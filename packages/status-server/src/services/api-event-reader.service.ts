import type { IDowntime, IIncident, IStatusContentServices } from '@stainlex/status';

import { apiPublicStates } from '../constants/api-incident-states.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IApiIncident } from '../interfaces/i-api-incident.js';
import type { ApiEventMapperService } from './api-event-mapper.service.js';
import { createDeletedSinceRefusal } from './api-refusal.function.js';

/** Reads the incident or the planned downtime that a call names, and answers with it (F50, appendix §D). */
export class ApiEventReaderService {
  /**
   * @param content - reads the page.
   * @param mapper - turns what is read into the answer.
   */
  constructor(
    private readonly content: IStatusContentServices,
    private readonly mapper: ApiEventMapperService,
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
   * @param id - what was written.
   * @returns the incident or the downtime with Statuspage's keys, as it is now.
   * @throws {RequestRefusedException} 404 when it was deleted since: a repeated `Idempotency-Key` can ask for such a one.
   */
  async readWritten(pageId: string, id: string): Promise<IApiIncident> {
    const event = await this.content.events.read(pageId, id);
    if (event === null) {
      throw createDeletedSinceRefusal('incident');
    }
    return this.mapper.mapEvent(pageId, event);
  }
}
