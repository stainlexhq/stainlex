import type { IMediaTypeModel } from '@stainlex/sdk-model';

/**
 * Lists the media types a body may be sent as beside the one its row shows.
 *
 * @param mediaTypes - every media type of the body, in spec order.
 * @param shown - the one the row shows, or `null` when there is no body.
 * @returns the others, in spec order; `undefined` when there is none, so the row has no such field.
 */
export const listOtherMediaTypes = (
  mediaTypes: readonly IMediaTypeModel[],
  shown: string | null,
): string[] | undefined => {
  const others = mediaTypes.map(({ mediaType }) => mediaType).filter((other) => other !== shown);
  return others.length === 0 ? undefined : others;
};
