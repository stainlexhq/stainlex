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
 * @returns nothing for an encoding, or several, that the gate cannot decode.
 */
export function createDecoders(encoding: string): Transform[] | undefined {
  switch (encoding.trim().toLowerCase()) {
    case '':
    case 'identity':
      return [];
    case 'gzip':
    case 'x-gzip':
      return [createGunzip(zlibOptions), createLimit()];
    case 'deflate':
      return [createInflate(zlibOptions), createLimit()];
    case 'br':
      return [createBrotliDecompress(brotliOptions), createLimit()];
    default:
      return undefined;
  }
}

/** Ends an answer with an error once it is too long. A small one can decode to a very long one. */
function createLimit(): Transform {
  let length = 0;
  return new Transform({
    transform: (chunk: Buffer, _encoding, done): void => {
      length += chunk.length;
      if (length > decodedBytes) {
        done(new Error('The decoded answer is too long.'));
      } else {
        done(null, chunk);
      }
    },
  });
}
