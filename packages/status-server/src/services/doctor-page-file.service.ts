import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { resolvePublishHeaders } from '@stainlex/status';

import { doctorAddressWords as words } from '../constants/doctor-address-words.constant.js';
import { doctorLimits } from '../constants/doctor-limits.constant.js';
import type { IDoctorAdvice, IDoctorFinding } from '../interfaces/i-doctor-finding.js';
import type { IDoctorPageFile } from '../interfaces/i-doctor-page-file.js';
import type { DoctorRequestService } from './doctor-request.service.js';

/** @returns a media type without its parameters. */
function toMediaType(header: string | undefined): string {
  return (header ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
}

/** @returns the finding about an address that serves the page in another way than the store has it. */
export function toAddressFinding(advice: IDoctorAdvice): IDoctorFinding {
  return {
    ...{ code: 'Status/PublicAddressWrong', severity: DiagnosticSeverity.warning },
    ...{ problem: advice.problem, nextStep: advice.nextStep },
  };
}

/** Compares how files are served with how stainlex stored them: the type, the cache and the cross-origin header (F50, part 3 §11). */
export class DoctorPageFileService {
  /** @param requests - knows from which site the files were opened. */
  constructor(private readonly requests: Pick<DoctorRequestService, 'isOpenToOtherSites'>) {}

  /**
   * Judges some files of the page.
   *
   * @param files - what the address served.
   * @returns one finding for each kind of fault, which names the files that have it.
   */
  listFaults(files: readonly IDoctorPageFile[]): IDoctorFinding[] {
    const served = files.filter(({ exchange }) => exchange.status === 200);
    const name = (some: readonly IDoctorPageFile[]): string[] => some.map(({ path }) => path);
    const { longestPageAgeSeconds } = doctorLimits;
    const notServed = files
      .filter((file) => !served.includes(file))
      .map(({ path, exchange }) =>
        exchange.failure === null ? `${path} (HTTP ${String(exchange.status)})` : path,
      );
    const wrongType = name(served.filter((file) => this.hasWrongType(file)));
    const wrongCache = name(served.filter((file) => this.hasWrongCache(file)));
    const closed = name(served.filter((file) => this.isClosed(file)));
    return [
      ...(notServed.length === 0 ? [] : [words.notServed(notServed)]),
      ...(wrongType.length === 0 ? [] : [words.wrongType(wrongType)]),
      ...(wrongCache.length === 0 ? [] : [words.wrongCache(wrongCache, longestPageAgeSeconds)]),
      ...(closed.length === 0 ? [] : [words.noOtherOrigin(closed)]),
    ].map(toAddressFinding);
  }

  private hasWrongType({ key, exchange }: IDoctorPageFile): boolean {
    return (
      toMediaType(exchange.headers['content-type']) !==
      toMediaType(resolvePublishHeaders(key).contentType)
    );
  }

  /** An asset never changes, so it may be kept for any time. */
  private hasWrongCache({ key, exchange }: IDoctorPageFile): boolean {
    const maxAge = /max-age=(\d+)/.exec(exchange.headers['cache-control'] ?? '')?.[1];
    return (
      !key.startsWith('assets/') &&
      (maxAge === undefined || Number(maxAge) > doctorLimits.longestPageAgeSeconds)
    );
  }

  /** Other sites read the JSON files; the front page stands for the rest of the store. */
  private isClosed({ key, exchange }: IDoctorPageFile): boolean {
    return !key.startsWith('assets/') && !this.requests.isOpenToOtherSites(exchange);
  }
}
