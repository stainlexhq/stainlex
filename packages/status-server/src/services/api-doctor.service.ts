import { ChangeTargetKind } from '@stainlex/status';

import { RouteScope } from '../enums/route-scope.enum.js';
import type { IApiCall, IApiCallLine } from '../interfaces/i-api-call.js';
import type { DoctorService } from './doctor.service.js';

/**
 * `GET P/doctor` (F50, appendix §D): what `status doctor` finds, from the running server. Statuspage has no such call, so the
 * names follow the rest of its API.
 */
export class ApiDoctorService {
  /**
   * @param createDoctor - makes the checks of one run; it is told whether a request came through a proxy.
   */
  constructor(private readonly createDoctor: (isProxySeen: boolean) => DoctorService) {}

  /** @returns the call, for the frame. It names hosts and stores, so it takes an owner's key. */
  listCalls(): readonly IApiCallLine[] {
    return [
      {
        ...{ method: 'GET', path: '/doctor', scope: RouteScope.admin },
        resource: ChangeTargetKind.page,
        answer: (call) => this.examine(call),
      },
    ];
  }

  private async examine({ headers }: IApiCall): Promise<Response> {
    const report = await this.createDoctor(headers.has('X-Forwarded-For')).run();
    return Response.json({
      is_failing: report.isFailing,
      checks: report.checks.map(({ name, findings }) => ({
        name,
        findings: findings.map(({ code, severity, problem, nextStep }) => ({
          ...{ code, severity, problem },
          next_step: nextStep,
        })),
      })),
    });
  }
}
