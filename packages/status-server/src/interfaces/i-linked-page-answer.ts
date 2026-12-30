import type { ILinkedPageRead } from '@stainlex/status';

/** What one try to read a listed status page gave (F50, hub design H4.3). It holds no word of that page. */
export interface ILinkedPageAnswer extends Pick<
  ILinkedPageRead,
  'state' | 'problem' | 'entityTag'
> {
  /** Whether it serves a stainlex `live.json`; `null` while that is not known. */
  isLiveFileThere: boolean | null;
  /** When it may be asked again, if it said so; else `null`. */
  retryAtMs: number | null;
}
