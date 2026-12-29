/**
 * Reads a stream into memory, and stops at the first piece that takes it over a limit.
 *
 * @param reader - reads the stream. The rest stays unread after a refusal: cancel it.
 * @param maxBytes - the most bytes.
 * @param toLimitError - makes the error of a stream that is longer.
 * @returns the bytes.
 */
export async function collectBytes(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maxBytes: number,
  toLimitError: () => Error,
): Promise<Uint8Array<ArrayBuffer>> {
  const pieces: Uint8Array[] = [];
  let size = 0;
  for (let read = await reader.read(); !read.done; read = await reader.read()) {
    size += read.value.byteLength;
    if (size > maxBytes) {
      throw toLimitError();
    }
    pieces.push(read.value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const piece of pieces) {
    bytes.set(piece, offset);
    offset += piece.byteLength;
  }
  return bytes;
}
