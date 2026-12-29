import {
  ChangeActorKind,
  ChangeTargetKind,
  createStatusId,
  type IChange,
  type IStatusStore,
} from '@stainlex/status';

import { deadSignInLinkWords } from '../constants/refusal-words.constant.js';
import { signInLinkRules } from '../constants/sign-in-link-rules.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { ILinkHolder } from '../interfaces/i-link-holder.js';
import type { IPageIdRow } from '../interfaces/i-page-id-row.js';
import type { ISignInLinkRequest } from '../interfaces/i-sign-in-link-request.js';
import type { ISignInLink } from '../interfaces/i-sign-in-link.js';
import type { IStatusServerModuleParts } from '../interfaces/i-status-server-module-parts.js';
import { hashText } from './hash-text.function.js';
import type { MemberService } from './member.service.js';

/**
 * The link that whoever controls the host can make (F50, design part 2 §9.5): how the first owner comes in, and anybody
 * when the identity provider is down.
 *
 * @remarks
 * It needs the database and nothing else: no provider, no mail, no key. Only the printed address has the token; the
 * database has its hash.
 */
export class SignInLinkService {
  /**
   * @param store - where the links are.
   * @param members - decides who comes in, and as what.
   * @param parts - make the tokens, tell the time, and give the changes their ids.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly members: MemberService,
    private readonly parts: Pick<IStatusServerModuleParts, 'secretSource' | 'clock' | 'random'>,
  ) {}

  /**
   * Makes a link, and the person when they are new.
   *
   * @param request - who it is for.
   * @returns the link.
   * @throws {SignInLinkRefusedException} when the address or the role does not fit; nothing is written then.
   */
  async createLink(request: ISignInLinkRequest): Promise<ISignInLink> {
    const grant = await this.members.resolveGrant(request);
    const token = this.parts.secretSource.createSecret();
    const nowMs = this.parts.clock.now().getTime();
    const expiresAtMs = nowMs + signInLinkRules.lifetimeMs;
    const change = await this.buildChange({
      actor: { kind: ChangeActorKind.host, id: null },
      action: signInLinkRules.makeAction,
      target: { kind: ChangeTargetKind.member, id: grant.id },
      writtenTexts: [{ name: 'role', text: grant.role }],
    });
    await this.store.outsideWrites.writeLogged(change, [
      ...(grant.isUnchanged ? [] : [this.members.toSaveStatement(grant, nowMs)]),
      {
        // By the address and not by the id: two commands at once may have made two ids for one new person.
        sql: `INSERT INTO signInAttempt (tokenHash, method, memberId, expiresAt)
          SELECT ?1, ?2, id, ?3 FROM member WHERE email = ?4`,
        values: [await hashText(token), signInLinkRules.method, expiresAtMs, grant.email],
      },
    ]);
    return {
      address: new URL(`${signInLinkRules.pathPrefix}${token}`, request.adminUrl).href,
      role: grant.role,
      expiresAt: new Date(expiresAtMs),
    };
  }

  /**
   * Finds out whom a link signs in. It uses nothing up, because programs that only look at links ask too.
   *
   * @param token - the token of the address.
   * @returns the person.
   * @throws {RequestRefusedException} 404 when the link is unknown, used or too old, or the person is disabled.
   */
  async requireHolder(token: string): Promise<ILinkHolder> {
    const [holder] = await this.store.reader.readAll<ILinkHolder>({
      sql: `SELECT member.id, member.name FROM signInAttempt JOIN member ON member.id = signInAttempt.memberId
        WHERE tokenHash = ?1 AND method = ?2 AND usedAt IS NULL AND expiresAt > ?3 AND disabledAt IS NULL`,
      values: [await hashText(token), signInLinkRules.method, this.parts.clock.now().getTime()],
    });
    if (holder === undefined) {
      throw new RequestRefusedException(404, new Map(), deadSignInLinkWords);
    }
    return holder;
  }

  /**
   * Uses a link up. Start the session only after it: then no two requests get one from the same link, and no sign-in is
   * without its row in the change log.
   *
   * @param token - the token of the address.
   * @returns the person to sign in.
   * @throws {RequestRefusedException} 404 when the link does not work, or another request was first.
   */
  async useLink(token: string): Promise<ILinkHolder> {
    const holder = await this.requireHolder(token);
    const [usedLinks] = await this.store.outsideWrites.write([
      {
        sql: 'UPDATE signInAttempt SET usedAt = ?1 WHERE tokenHash = ?2 AND usedAt IS NULL',
        values: [this.parts.clock.now().getTime(), await hashText(token)],
      },
    ]);
    if (usedLinks !== 1) {
      throw new RequestRefusedException(404, new Map(), deadSignInLinkWords);
    }
    const change = await this.buildChange({
      actor: { kind: ChangeActorKind.member, id: holder.id },
      action: signInLinkRules.useAction,
      target: { kind: ChangeTargetKind.member, id: holder.id },
      writtenTexts: [],
    });
    await this.store.outsideWrites.writeLogged(change, []);
    return holder;
  }

  /** @returns the change with its id and its page. Before the set-up there is no page, and its id is empty. */
  private async buildChange(change: Omit<IChange, 'id' | 'pageId'>): Promise<IChange> {
    const [page] = await this.store.reader.readAll<IPageIdRow>({
      sql: 'SELECT id FROM page ORDER BY id LIMIT 1',
      values: [],
    });
    return { id: createStatusId(this.parts.random), pageId: page?.id ?? '', ...change };
  }
}
