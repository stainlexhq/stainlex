import { ImageKind, ImageKindService, logLine, type LogLine } from '@stainlex/status';

import { settingsLimits } from '../constants/settings-limits.constant.js';
import { settingsWords } from '../constants/settings-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IImageField, IImageReading } from '../interfaces/i-image-slot.js';
import { readOptionalText } from './sent-form.function.js';
import type { TeamImageService } from './team-image.service.js';

const { images: words } = settingsWords;

/**
 * Takes the images somebody sends (F50, design part 3 §11). They are a stranger's bytes: the name and the type that come with
 * them are never believed, and nothing opens them.
 */
export class ImageUploadService {
  private readonly kinds = new ImageKindService();

  /**
   * @param images - stores them.
   * @param reportFailure - told, in one line, of an image the store did not take.
   */
  constructor(
    private readonly images: TeamImageService,
    private readonly reportFailure: (line: LogLine) => void,
  ) {}

  /**
   * Reads the field of one image, and stores a new file at once, so that it can be looked at before it is saved.
   *
   * @param form - the sent form.
   * @param slot - which image.
   * @returns the key of the image to have, or what is wrong with the file; rejects with 400 when the hidden field does not
   *   name an image, which our own form never sends.
   */
  async readImage(form: FormData, slot: IImageField): Promise<IImageReading> {
    const chosenKey = readOptionalText(form, slot.keyName);
    if (chosenKey !== null && !this.images.isImageKey(chosenKey)) {
      throw new RequestRefusedException(400);
    }
    const file = form.get(slot.fileName);
    // A browser sends a file without a name and without bytes for a field nobody filled in.
    if (!(file instanceof File) || (file.name === '' && file.size === 0)) {
      return { key: form.has(slot.removeName) ? null : chosenKey };
    }
    return this.takeFile(file, slot, chosenKey);
  }

  /**
   * Stores an image that was chosen before once more, just before it is saved.
   *
   * @param key - its key.
   * @returns what is wrong: the image is gone, or the store does not answer; `undefined` when nothing is.
   */
  async renewImage(key: string): Promise<string | undefined> {
    try {
      return (await this.images.renew(key)) ? undefined : words.gone;
    } catch {
      this.reportFailure(logLine`An image could not be stored`);
      return words.notStored;
    }
  }

  /**
   * Stores an image that nobody has looked at yet.
   *
   * @param bytes - the whole file, no larger than an image may be.
   * @param slot - which image it is to be.
   * @param chosenKey - the image that stays when this one cannot be taken; `null` for none.
   * @returns its key, or what is wrong with it.
   */
  async takeBytes(
    bytes: Uint8Array<ArrayBuffer>,
    slot: Pick<IImageField, 'kinds'>,
    chosenKey: string | null,
  ): Promise<IImageReading> {
    const kind = this.kinds.resolveKind(bytes);
    if (kind === null || !slot.kinds.includes(kind)) {
      return { key: chosenKey, error: this.describeWrongKind(bytes, kind, slot) };
    }
    return this.store(bytes, kind, chosenKey);
  }

  /** Stores a new file, or says why not; then the image chosen before it stays. */
  private async takeFile(
    file: File,
    slot: IImageField,
    chosenKey: string | null,
  ): Promise<IImageReading> {
    if (file.size > settingsLimits.imageBytes) {
      return { key: chosenKey, error: words.tooLarge(toMegabytes(file.size)) };
    }
    return this.takeBytes(new Uint8Array(await file.arrayBuffer()), slot, chosenKey);
  }

  private async store(
    bytes: Uint8Array<ArrayBuffer>,
    kind: ImageKind,
    chosenKey: string | null,
  ): Promise<IImageReading> {
    try {
      return { key: await this.images.store(bytes, kind) };
    } catch {
      this.reportFailure(logLine`An image could not be stored`);
      return { key: chosenKey, error: words.notStored };
    }
  }

  /** @returns what to do about a file that is not an image of the right kind. */
  private describeWrongKind(
    bytes: Uint8Array,
    kind: ImageKind | null,
    { kinds }: Pick<IImageField, 'kinds'>,
  ): string {
    if (kind === ImageKind.icon) {
      return words.isForTab;
    }
    if (this.kinds.isSvg(bytes)) {
      return words.isSvg;
    }
    return kinds.includes(ImageKind.icon) ? words.notAnIcon : words.notALogo;
  }
}

/** @returns a size with one digit after the point, rounded up, so that nothing over the limit reads like the limit. */
function toMegabytes(bytes: number): string {
  return (Math.ceil((bytes / settingsLimits.imageBytes) * 10) / 10).toFixed(1);
}
