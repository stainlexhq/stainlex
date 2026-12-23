import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when Postman has no collection with the UID (diagnostic `Postman/CollectionNotFound`).
 *
 * @remarks
 * Exit `1`: the message names both fixes (PC-11).
 */
export class PostmanCollectionNotFoundException extends DomainException {
  readonly code = 'Postman/CollectionNotFound';

  readonly exitCode = 1;

  /**
   * @param collectionUid - the UID asked for.
   */
  constructor(readonly collectionUid: string) {
    super(
      `Postman has no collection ${collectionUid}: import the generated file once in Postman and use its UID, or rerun with --create --workspace <id>.`,
      [collectionUid],
    );
  }
}
