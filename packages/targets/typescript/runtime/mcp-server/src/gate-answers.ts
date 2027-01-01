import { Transform } from 'node:stream';
import { constants, createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';

/** How many bytes a compressed answer may have when it is decoded. */
const decodedBytes = 64 * 1024 * 1024;

/** As browsers do, an answer is decoded as far as it goes, and one without a body is no error. */
const zlibOptions = { flush: constants.Z_SYNC_FLUSH, finishFlush: constants.Z_SYNC_FLUSH };
const brotliOptions = {
  flush: constants.BROTLI_OPERATION_FLUSH,
  finishFlush: constants.BROTLI_OPERATION_FLUSH,
};

/**
 * Lists the streams that decode an answer before the mask reads it, as the mask finds nothing in compressed data. The
 * gate asks for no compression, and some APIs compress all the same.
 *
 * @param encoding the `content-encoding` of the answer, empty when it has none.
 * @param reportCut told why, in words for the model, just before an answer that is too long is cut off.
 * @returns nothing for an encoding, or several, that the gate cannot decode.
 */
export function createDecoders(
  encoding: string,
  reportCut: (reason: string) => void,
): Transform[] | undefined {
  switch (encoding.trim().toLowerCase()) {
    case '':
    case 'identity':
      return [];
    case 'gzip':
    case 'x-gzip':
      return [createGunzip(zlibOptions), createLimit(reportCut)];
    case 'deflate':
      return [createInflate(zlibOptions), createLimit(reportCut)];
    case 'br':
      return [createBrotliDecompress(brotliOptions), createLimit(reportCut)];
    default:
      return undefined;
  }
}

/** Ends an answer with an error once it is too long. A small one can decode to a very long one. */
function createLimit(reportCut: (reason: string) => void): Transform {
  let length = 0;
  return new Transform({
    transform: (chunk: Buffer, _encoding, done): void => {
      length += chunk.length;
      if (length > decodedBytes) {
        const reason = `An answer of the API was larger than ${decodedBytes / 1024 / 1024} MB when decoded, so it was cut off. Ask for less, for example with a limit or a filter.`;
        reportCut(reason);
        done(new Error(reason));
      } else {
        done(null, chunk);
      }
    },
  });
}
