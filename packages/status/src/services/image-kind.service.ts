import { ImageKind } from '../enums/image-kind.enum.js';

/** What every PNG begins with. */
const pngStart = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** What every JPEG begins with. */
const jpegStart = [0xff, 0xd8, 0xff];

/** What every icon file begins with; the number of its pictures follows. */
const iconStart = [0x00, 0x00, 0x01, 0x00];

/** How long the head of an icon file is, and the entry of each picture after it. */
const iconHeadLength = 6;
const iconEntryLength = 16;

/** How much of a file is looked at for the beginning of an SVG, which may have remarks before it. */
const svgSearchLength = 4096;

/**
 * Tells what kind of image a file is, by its bytes alone (F50, design part 3 §11). A name and a type that came with an upload
 * say what somebody wants us to believe.
 */
export class ImageKindService {
  /**
   * @param bytes - the whole file.
   * @returns its kind; `null` when it is none the page takes.
   */
  resolveKind(bytes: Uint8Array): ImageKind | null {
    if (startsWith(bytes, pngStart) && readAscii(bytes, 12, 16) === 'IHDR') return ImageKind.png;
    if (startsWith(bytes, jpegStart)) return ImageKind.jpeg;
    if (readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 15) === 'WEBPVP8') {
      return ImageKind.webp;
    }
    return isIcon(bytes) ? ImageKind.icon : null;
  }

  /**
   * Tells whether a file that is none of the kinds is an SVG, so that a person can be told what to do instead.
   *
   * @param bytes - the whole file.
   * @returns whether it reads like one.
   */
  isSvg(bytes: Uint8Array): boolean {
    return /<svg[\s>]/i.test(new TextDecoder().decode(bytes.subarray(0, svgSearchLength)));
  }
}

/** @returns whether the file begins with these bytes. */
function startsWith(bytes: Uint8Array, start: readonly number[]): boolean {
  return start.every((byte, index) => bytes[index] === byte);
}

/** @returns a part of the file as letters. */
function readAscii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}

/** @returns whether the file is an icon with at least one picture, and is long enough for the list of them. */
function isIcon(bytes: Uint8Array): boolean {
  const count = (bytes[4] ?? 0) + (bytes[5] ?? 0) * 256;
  const isLongEnough = bytes.length > iconHeadLength + count * iconEntryLength;
  return startsWith(bytes, iconStart) && count > 0 && isLongEnough;
}
