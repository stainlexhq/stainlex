import type { ITableExport } from '../interfaces/i-table-export.js';

/** What of a table that holds nothing but secrets, or hashes of them, is exported: nothing. */
const nothing: Pick<ITableExport, 'columns'> = { columns: [] };

/**
 * What `status export` gives of each table of the status database, and what it leaves out (F50, design appendix §A and §C).
 *
 * @remarks
 * **Every column of every table is named here, on one side or the other.** The export reads only what `columns` names, so a
 * column somebody adds later stays inside until its owner has decided, and a test fails until then.
 *
 * Left out is what lets somebody in or proves who somebody is, and every hash: of a token, of a browser, of an address. None
 * of it is of use in another place. The rows are in the order of the columns, so the change log begins with `at`.
 */
export const exportColumns: Readonly<Record<string, ITableExport>> = {
  schemaStep: { columns: ['version', 'appliedAt'], leftOut: [] },
  page: {
    columns: ['id', 'revision', 'name', 'timeZone', 'settingsJson'],
    leftOut: ['suppressionKey'],
  },
  publication: {
    columns: [
      ...['pageId', 'publisherId', 'publishedRevision', 'serial', 'publishedAt', 'passStartedAt'],
      ...['takenInAt', 'restoredAt', 'failingSince', 'lastError', 'lastDrillAt'],
      ...['publishedChangeMark', 'takenBackChangeMark', 'ownAfterRevision'],
      ...['behindSince', 'strayFileCount', 'leavesMissingSince'],
    ],
    leftOut: [],
  },
  change: {
    columns: [
      ...[
        'at',
        'id',
        'pageId',
        'guard',
        'actorKind',
        'actorId',
        'action',
        'targetKind',
        'targetId',
      ],
      ...['detailJson', 'mark'],
    ],
    leftOut: [],
  },
  componentGroup: {
    columns: ['id', 'pageId', 'name', 'description', 'position', 'createdAt', 'updatedAt'],
    leftOut: [],
  },
  component: {
    columns: [
      ...['id', 'pageId', 'groupId', 'name', 'description', 'position', 'startDate', 'createdAt'],
      ...['updatedAt', 'ownStatus', 'isUptimeShown', 'isShownOnlyWhenDegraded', 'isAutomatic'],
      ...['isAutomaticTold', 'confirmMs', 'clearMs', 'archivedAt'],
    ],
    leftOut: [],
  },
  componentCheck: { columns: ['componentId', 'checkName', 'fixedStatus'], leftOut: [] },
  componentStatusSpan: {
    columns: ['componentId', 'startedAt', 'endedAt', 'status', 'id'],
    leftOut: [],
  },
  componentClaim: {
    columns: ['componentId', 'startedAt', 'endedAt', 'claimedBy', 'status', 'isImported'],
    leftOut: [],
  },
  componentDay: {
    columns: ['componentId', 'day', 'majorSeconds', 'partialSeconds', 'isCorrected'],
    leftOut: [],
  },
  incident: {
    columns: [
      ...['id', 'pageId', 'kind', 'state', 'name', 'impact', 'impactOverride', 'origin'],
      ...['isAutomatic', 'isBackfilled', 'startedAt', 'createdAt', 'updatedAt', 'publishedAt'],
      ...['monitoringAt', 'resolvedAt', 'scheduledFor', 'scheduledUntil', 'stepsJson'],
      ...['postmortemText', 'postmortemPublishedAt', 'metadataJson', 'teamRemindersJson'],
    ],
    leftOut: [],
  },
  incidentComponent: { columns: ['incidentId', 'componentId', 'status'], leftOut: [] },
  incidentUpdate: {
    columns: [
      ...['incidentId', 'displayAt', 'id', 'state', 'body', 'createdAt', 'editedAt', 'isPublic'],
      ...['isTellingWanted', 'isTold', 'componentsJson'],
    ],
    leftOut: [],
  },
  signal: {
    columns: [
      ...['componentId', 'state', 'failingSince', 'passingSince', 'dismissedSince', 'incidentId'],
      ...['automaticDay', 'automaticCount'],
    ],
    leftOut: [],
  },
  feedSource: { columns: ['store', 'location', 'writtenAt', 'readAt', 'feedJson'], leftOut: [] },
  emergencyEntry: {
    columns: ['id', 'state', 'reason', 'documentJson', 'seenAt', 'isTellingDecided'],
    leftOut: [],
  },
  member: {
    columns: ['id', 'name', 'email', 'role', 'createdAt', 'lastSignInAt', 'disabledAt'],
    leftOut: [],
  },
  memberIdentity: { columns: ['issuer', 'subject', 'memberId'], leftOut: [] },
  apiToken: {
    columns: [
      ...['id', 'name', 'scope', 'createdBy', 'createdAt', 'expiresAt', 'lastUsedAt', 'revokedAt'],
    ],
    leftOut: ['tokenHash'],
  },
  template: {
    columns: [
      ...['id', 'pageId', 'folder', 'name', 'kind', 'title', 'body', 'state', 'componentIdsJson'],
      'isTold',
    ],
    leftOut: [],
  },
  subscriber: {
    columns: [
      ...['id', 'pageId', 'channel', 'address', 'state', 'isWholePage', 'createdAt', 'confirmedAt'],
      ...['consentJson', 'quarantinedAt'],
    ],
    // Whoever has the token can change and end the subscription.
    leftOut: ['addressHash', 'linkToken'],
  },
  subscriberComponent: { columns: ['subscriberId', 'componentId'], leftOut: [] },
  // Without the hash of who left, the rest says nothing.
  suppression: { ...nothing, leftOut: ['addressHash', 'at', 'reason', 'recordedAt'] },
  notice: {
    columns: [
      ...['id', 'pageId', 'subjectKind', 'subjectId', 'kind', 'occasion', 'isByPerson'],
      ...['detailJson', 'createdAt', 'fannedOutAt', 'finishedAt', 'countsJson'],
    ],
    leftOut: [],
  },
  delivery: {
    columns: [
      ...['noticeId', 'subscriberId', 'state', 'attempts', 'dueAt', 'leaseUntil', 'reason'],
      'newerNoticeId',
    ],
    leftOut: [],
  },
  mailPause: { columns: ['channel', 'since', 'untilAt', 'reason', 'isForAll'], leftOut: [] },
  mailTest: {
    columns: ['channel', 'address', 'sender', 'sentAt', 'passedSender', 'passedAt'],
    leftOut: ['token'],
  },
  linkedPage: {
    columns: [
      ...['id', 'pageId', 'name', 'url', 'groupName', 'position', 'logoKey', 'isRead'],
      ...['createdAt', 'updatedAt'],
    ],
    leftOut: [],
  },
  linkedPageRead: {
    columns: [
      ...['linkedPageId', 'state', 'stateSince', 'readAt', 'triedAt', 'retryAt', 'problem'],
      ...['isLiveFileThere', 'entityTag', 'isTold'],
    ],
    leftOut: [],
  },
  // Read from another service for one import, with the addresses of its subscribers.
  importItem: {
    ...nothing,
    leftOut: ['importId', 'kind', 'externalId', 'documentJson', 'state', 'readAt'],
  },
  importedRow: { columns: ['kind', 'externalId', 'at'], leftOut: ['writtenHash'] },
  lease: { columns: ['id', 'holder', 'expiresAt', 'fileId'], leftOut: [] },
  stoppedPart: { columns: ['part', 'stoppedAt', 'isTold', 'claimedAt', 'backAt'], leftOut: [] },
  session: {
    ...nothing,
    leftOut: ['tokenHash', 'memberId', 'method', 'createdAt', 'freshAt', 'expiresAt', 'formToken'],
  },
  signInAttempt: {
    ...nothing,
    leftOut: [
      ...['tokenHash', 'method', 'memberId', 'browserHash', 'codeVerifier', 'nonce', 'returnTo'],
      ...['expiresAt', 'usedAt'],
    ],
  },
  // The bucket is a hash of who asked. What is left says nothing.
  rateCount: { ...nothing, leftOut: ['bucket', 'windowStart', 'count'] },
};

/** The tables that say who subscribes and what was sent to each: `--without-subscribers` leaves them out. */
export const subscriberTables: ReadonlySet<string> = new Set([
  ...['subscriber', 'subscriberComponent', 'delivery'],
]);
