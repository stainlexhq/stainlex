import {
  ChangeTargetKind,
  createStatusId,
  type IContentRequest,
  type IStatusStore,
} from '@stainlex/status';

import { apiRules } from '../constants/api-rules.constant.js';
import { memberActions } from '../constants/member-actions.constant.js';
import { restoredKeyWords } from '../constants/refusal-words.constant.js';
import { isPageRestoredSql } from '../constants/restored-page.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IApiKey } from '../interfaces/i-api-key.js';
import type { INewApiKey } from '../interfaces/i-new-api-key.js';
import type { IPeopleView } from '../interfaces/i-people-view.js';
import type { IStatusServerModuleParts } from '../interfaces/i-status-server-module-parts.js';
import type { IWorkingApiKeyRow } from '../interfaces/i-working-api-key-row.js';
import type { IWorkingApiKey } from '../interfaces/i-working-api-key.js';
import { hashText } from './hash-text.function.js';
import { limitKeyScope } from './route-permission.function.js';

const dayMs = 24 * 60 * 60 * 1000;

/**
 * Says whether a key still works.
 *
 * @param key - the key.
 * @param nowMs - now, in milliseconds since 1970.
 * @returns whether nobody has ended it and its time is not over.
 */
export function isKeyAlive({ revokedAt, expiresAt }: IApiKey, nowMs: number): boolean {
  return revokedAt === null && expiresAt > nowMs;
}

/** @returns the keys that a person made and that still work. */
export function listLiveKeys(
  { keys, nowMs }: Pick<IPeopleView, 'keys' | 'nowMs'>,
  makerId: string,
): IApiKey[] {
  return keys.filter((key) => key.makerId === makerId && isKeyAlive(key, nowMs));
}

/**
 * Makes, lists, finds and ends the API keys (F50, design part 3 §12), each change with its row in the change log.
 *
 * @remarks
 * A key is shown to whoever makes it, once. The database has its hash, so neither a backup nor an owner can give it again.
 *
 * Making and ending do not ask who calls: their route has the role owner and needs a recent sign-in.
 */
export class ApiKeyService {
  /**
   * @param store - where the keys are.
   * @param parts - make the secrets and the ids, and tell the time.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly parts: Pick<IStatusServerModuleParts, 'secretSource' | 'clock' | 'random'>,
  ) {}

  /** @returns every key, the newest first, also the ones that are over. */
  async listKeys(): Promise<IApiKey[]> {
    return this.store.reader.readAll<IApiKey>({
      sql: `SELECT apiToken.id, apiToken.name, apiToken.scope, apiToken.createdBy AS makerId,
          member.name AS makerName, member.role AS makerRole, apiToken.createdAt, apiToken.expiresAt, apiToken.lastUsedAt, apiToken.revokedAt
        FROM apiToken LEFT JOIN member ON member.id = apiToken.createdBy
        ORDER BY apiToken.createdAt DESC, apiToken.id`,
      values: [],
    });
  }

  /**
   * Finds the key that came with a call of the API.
   *
   * @param secret - the key as it was sent.
   * @returns the key, which reaches no further than the role that its maker has now; `null` for one that is unknown, over or
   *   ended, and nothing says which.
   * @throws {RequestRefusedException} 403 while a restored page waits for an owner: a key that was ended after the backup
   *   is back in it.
   */
  async findWorkingKey(secret: string): Promise<IWorkingApiKey | null> {
    const [row] = await this.store.reader.readAll<IWorkingApiKeyRow>({
      sql: `SELECT apiToken.id, apiToken.name, apiToken.scope, apiToken.lastUsedAt, member.role AS makerRole,
          ${isPageRestoredSql} AS isPageRestored
        FROM apiToken JOIN member ON member.id = apiToken.createdBy
        WHERE tokenHash = ?1 AND revokedAt IS NULL AND expiresAt > ?2`,
      values: [await hashText(secret), this.parts.clock.now().getTime()],
    });
    if (row === undefined) {
      return null;
    }
    const { isPageRestored, makerRole, ...key } = row;
    if (isPageRestored === 1) {
      throw new RequestRefusedException(403, new Map(), restoredKeyWords);
    }
    return { ...key, scope: limitKeyScope(key.scope, makerRole) };
  }

  /**
   * Notes that a key was used, once an hour at most, so that a call costs no write for it.
   *
   * @param key - the key as it was found.
   */
  async noteUse({ id, lastUsedAt }: IWorkingApiKey): Promise<void> {
    const nowMs = this.parts.clock.now().getTime();
    if (lastUsedAt !== null && nowMs - lastUsedAt < apiRules.lastUseExactnessMs) {
      return;
    }
    await this.store.outsideWrites.write([
      { sql: 'UPDATE apiToken SET lastUsedAt = ?1 WHERE id = ?2', values: [nowMs, id] },
    ]);
  }

  /**
   * Makes a key.
   *
   * @param request - who makes it.
   * @param key - what it is for, what it may do and in how many days it ends.
   * @returns the key, to show now and never again; `null` for a form that was sent twice, whose key was shown the first
   *   time.
   */
  async makeKey(
    { change }: IContentRequest,
    { name, scope, lifetimeDays }: INewApiKey,
  ): Promise<string | null> {
    const id = createStatusId(this.parts.random);
    const secret = this.parts.secretSource.createSecret();
    const nowMs = this.parts.clock.now().getTime();
    const { target } = await this.store.outsideWrites.writeLogged(
      {
        ...change,
        action: memberActions.makeKey,
        target: { kind: ChangeTargetKind.apiToken, id, isNew: true },
        writtenTexts: [
          { name: 'name', text: name },
          { name: 'scope', text: scope },
          { name: 'lifetimeDays', text: String(lifetimeDays) },
        ],
      },
      [
        {
          sql: `INSERT INTO apiToken (id, name, tokenHash, scope, createdBy, createdAt, expiresAt)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
          values: [
            ...[id, name, await hashText(secret), scope, change.actor.id],
            ...[nowMs, nowMs + lifetimeDays * dayMs],
          ],
        },
      ],
    );
    return target.id === id ? secret : null;
  }

  /**
   * Ends a key at once. A key that is over already stays as it is, and nothing is logged.
   *
   * @param request - who ends it.
   * @param keyId - `apiToken.id`.
   * @throws {RequestRefusedException} 404 when there is no such key.
   */
  async endKey({ change }: IContentRequest, keyId: string): Promise<void> {
    const key = (await this.listKeys()).find(({ id }) => id === keyId);
    if (key === undefined) {
      throw new RequestRefusedException(404);
    }
    const nowMs = this.parts.clock.now().getTime();
    if (!isKeyAlive(key, nowMs)) {
      return;
    }
    await this.store.outsideWrites.writeLogged(
      {
        ...change,
        action: memberActions.endKey,
        target: { kind: ChangeTargetKind.apiToken, id: keyId },
        writtenTexts: [],
      },
      [
        {
          sql: 'UPDATE apiToken SET revokedAt = ?1 WHERE id = ?2 AND revokedAt IS NULL',
          values: [nowMs, keyId],
        },
      ],
    );
  }
}
