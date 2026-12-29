import { statfs } from 'node:fs/promises';

import type { IHostDisk, IHostDiskState } from '@stainlex/status-server';

import { DiskUnreadableException } from '../exceptions/disk-unreadable.exception.js';
import type { IDiskStatistics } from '../interfaces/i-disk-statistics.js';

/**
 * The network file systems by the number that `statfs` gives on Linux
 * (https://man7.org/linux/man-pages/man2/statfs.2.html).
 */
const networkKindsByType: ReadonlyMap<number, string> = new Map([
  [0x6969, 'NFS'],
  [0x517b, 'SMB'],
  [0xfe534d42, 'SMB'],
  [0xff534d42, 'SMB'],
  [0x00c36400, 'Ceph'],
  [0x5346414f, 'AFS'],
]);

/** A path on another machine, as Windows writes it. */
const windowsSharePattern = /^\\\\[^?.\\]/;

/** Looks at the disk of a folder (F50, design part 1 §4.1). */
export class NodeHostDisk implements IHostDisk {
  /**
   * @param folder - the absolute folder.
   * @param platform - the running system; only a test gives another.
   * @param readStatistics - asks the system; only a test gives another.
   */
  constructor(
    private readonly folder: string,
    private readonly platform: NodeJS.Platform = process.platform,
    private readonly readStatistics: (folder: string) => Promise<IDiskStatistics> = statfs,
  ) {}

  /** @inheritdoc */
  async read(): Promise<IHostDiskState> {
    try {
      const { bavail, bsize, type } = await this.readStatistics(this.folder);
      return { freeBytes: bavail * bsize, networkKind: this.describeNetwork(type) };
    } catch (error) {
      const reason = error instanceof Error && 'code' in error ? String(error.code) : 'unknown';
      throw new DiskUnreadableException(this.folder, reason);
    }
  }

  /** The numbers of other systems mean something else, so there only a Windows share is known. */
  private describeNetwork(type: number): string | null {
    if (this.platform === 'win32') {
      return windowsSharePattern.test(this.folder) ? 'a Windows share' : null;
    }
    // A 32-bit system gives the high numbers as negative ones.
    return this.platform === 'linux' ? (networkKindsByType.get(type >>> 0) ?? null) : null;
  }
}
