import type { IPropertyModel } from '@stainlex/sdk-model';

/** What a v2 response struct is written from (`ResponseStructService.renderStruct`). */
export interface IGoResponseStruct {
  /** The struct's type name. */
  name: string;
  /** Its doc, or `null`. */
  description: string | null;
  /** Its properties, request-only ones included. */
  properties: readonly IPropertyModel[];
  /** The declared model it embeds last (`IGoMethodResponse.embeddedTypeName`), or `null`. */
  embeddedTypeName: string | null;
}
