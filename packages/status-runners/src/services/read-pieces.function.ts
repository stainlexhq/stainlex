import { open } from 'node:fs/promises';

import { uploadPieceBytes } from '@stainlex/monitor-runners';

/**
 * Reads a file piece by piece, in the size the object stores take.
 *
 * @param path - the file.
 * @returns the pieces, each a buffer of its own; only the last is smaller.
 */
export async function* readPieces(path: string): AsyncGenerator<Uint8Array> {
  const file = await open(path, 'r');
  try {
    for (;;) {
      const piece = new Uint8Array(uploadPieceBytes);
      const length = await fillPiece(file, piece);
      if (length > 0) yield piece.subarray(0, length);
      if (length < uploadPieceBytes) return;
    }
  } finally {
    await file.close();
  }
}

/** Reads on until a piece is full or the file ends: one read may give less than was asked for. */
async function fillPiece(
  file: Awaited<ReturnType<typeof open>>,
  piece: Uint8Array,
): Promise<number> {
  let length = 0;
  while (length < piece.byteLength) {
    const { bytesRead } = await file.read(piece, length, piece.byteLength - length);
    if (bytesRead === 0) break;
    length += bytesRead;
  }
  return length;
}
