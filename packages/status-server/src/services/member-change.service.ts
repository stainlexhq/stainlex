import { DomainException } from '@stainlex/diagnostics';
import {
  ChangeTargetKind,
  createStatusId,
  type IChange,
  type IChangeRecord,
  type IChangeText,
  type IContentRequest,
  type IStatusStatement,
  type IStatusStore,
} from '@stainlex/status';

import { memberActions } from '../constants/member-actions.constant.js';
import { MemberChangeRefusal } from '../enums/member-change-refusal.enum.js';
import type { MemberRole } from '../enums/member-role.enum.js';
import { MemberChangeRefusedException } from '../exceptions/member-change-refused.exception.js';
import type { IMemberStep } from '../interfaces/i-member-step.js';
import type { IMemberNames } from '../interfaces/i-member-names.js';
import type { INewMember } from '../interfaces/i-new-member.js';
import type { IStatusServerModuleParts } from '../interfaces/i-status-server-module-parts.js';
import type { MemberService } from './member.service.js';
import { isOnlyOwner } from './only-owner.function.js';
import type { SessionService } from './session.service.js';

/**
 * Whether somebody other than the person `?1` is an owner who may come in. A write that needs one puts `NULL` where the
 * table takes none when there is not, so the database itself refuses it, with its row in the change log.
 */
const hasOtherOwner =
  "EXISTS (SELECT 1 FROM member WHERE role = 'owner' AND disabledAt IS NULL AND id <> ?1)";

/**
 * Makes an owner's changes to the people of the team (F50, design part 2 §9.3), each with its row in the change log.
 *
 * @remarks
 * Nobody is ever deleted: the change log and the keys name people for years. Somebody who leaves is switched off.
 *
 * It does not ask who calls: its route has the role owner and needs a recent sign-in.
 */
export class MemberChangeService {
  /**
   * @param store - where the people are.
   * @param members - reads them.
   * @param sessions - ends the sessions of somebody who is switched off or signed out.
   * @param sources - the only source of now, and that of a new person's id.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly members: MemberService,
    private readonly sessions: SessionService,
    private readonly sources: Pick<IStatusServerModuleParts, 'clock' | 'random'>,
  ) {}

  /**
   * Adds somebody who has not signed in yet. Their first sign-in with this address, vouched for by a provider, makes the
   * person theirs.
   *
   * @param request - who adds them.
   * @param member - the person.
   * @returns the person's id; for a form that was sent twice, that of the first time.
   * @throws {MemberChangeRefusedException} `emailTaken`.
   */
  async add(request: IContentRequest, { name, email, role }: INewMember): Promise<string> {
    const id = createStatusId(this.sources.random);
    try {
      const { target } = await this.write(
        request,
        { action: memberActions.add, id, isNew: true, role },
        [
          {
            sql: 'INSERT INTO member (id, name, email, role, createdAt) VALUES (?1, ?2, ?3, ?4, ?5)',
            values: [id, name, email, role, this.sources.clock.now().getTime()],
          },
        ],
      );
      return target.id;
    } catch (error) {
      const isTaken = (await this.members.findByEmail(email)) !== null;
      this.assertNotReason(error, isTaken, MemberChangeRefusal.emailTaken);
      throw error;
    }
  }

  /**
   * Changes what somebody is called, also in everything they have done already.
   *
   * @param request - who changes it: an owner, or the person themselves.
   * @param memberId - the person, who exists.
   * @param names - the new name, and the one they have.
   */
  async rename(request: IContentRequest, memberId: string, names: IMemberNames): Promise<void> {
    if (names.name === names.oldName) {
      return;
    }
    await this.write(request, { action: memberActions.rename, id: memberId, names }, [
      { sql: 'UPDATE member SET name = ?2 WHERE id = ?1', values: [memberId, names.name] },
    ]);
  }

  /**
   * Changes what somebody may do, from their next request on.
   *
   * @param request - who changes it.
   * @param memberId - the person, who exists.
   * @param role - the new role.
   * @param endedKeyIds - the API keys to end with it, for the change log; empty to leave all of theirs alone.
   * @throws {MemberChangeRefusedException} `lastOwner`.
   */
  async changeRole(
    request: IContentRequest,
    memberId: string,
    role: MemberRole,
    endedKeyIds: readonly string[],
  ): Promise<void> {
    const step = { action: memberActions.changeRole, id: memberId, role, endedKeyIds };
    await this.writeWithOwnerLeft(request, step, [
      {
        sql: `UPDATE member SET role = CASE WHEN ?2 = 'owner' OR ${hasOtherOwner} THEN ?2 END WHERE id = ?1`,
        values: [memberId, role],
      },
      ...this.buildKeyEnds(endedKeyIds),
    ]);
  }

  /**
   * Switches somebody off: every session of theirs ends in the same batch, so that none of them lives again when they are
   * let back in, and no way to sign in works for them.
   *
   * @param request - who does it.
   * @param memberId - the person, who exists.
   * @param endedKeyIds - the API keys to end with it, for the change log; empty to leave all of theirs alone.
   * @throws {MemberChangeRefusedException} `lastOwner`.
   */
  async switchOff(
    request: IContentRequest,
    memberId: string,
    endedKeyIds: readonly string[],
  ): Promise<void> {
    const nowMs = this.sources.clock.now().getTime();
    const step = { action: memberActions.switchOff, id: memberId, endedKeyIds };
    await this.writeWithOwnerLeft(request, step, [
      {
        sql: `UPDATE member SET disabledAt = ?2, role = CASE WHEN ${hasOtherOwner} THEN role END WHERE id = ?1`,
        values: [memberId, nowMs],
      },
      ...this.buildKeyEnds(endedKeyIds),
      this.sessions.buildMemberSessionsEnd(memberId),
    ]);
  }

  /**
   * Lets somebody back in, with the role and the ways to sign in they had. They sign in anew.
   *
   * @param request - who does it.
   * @param memberId - the person, who exists.
   */
  async letBackIn(request: IContentRequest, memberId: string): Promise<void> {
    await this.write(request, { action: memberActions.letBackIn, id: memberId }, [
      { sql: 'UPDATE member SET disabledAt = NULL WHERE id = ?1', values: [memberId] },
    ]);
  }

  /**
   * Signs somebody out on all their devices.
   *
   * @param request - who does it.
   * @param memberId - the person, who exists.
   */
  async endSessions(request: IContentRequest, memberId: string): Promise<void> {
    await this.write(request, { action: memberActions.endSessions, id: memberId }, [
      this.sessions.buildMemberSessionsEnd(memberId),
    ]);
  }

  /** @returns what ends API keys at once, for the batch of a change to who made them. */
  private buildKeyEnds(keyIds: readonly string[]): IStatusStatement[] {
    const nowMs = this.sources.clock.now().getTime();
    return keyIds.map((keyId) => ({
      sql: 'UPDATE apiToken SET revokedAt = ?1 WHERE id = ?2 AND revokedAt IS NULL',
      values: [nowMs, keyId],
    }));
  }

  /** Makes a change that the database refuses when it would leave no owner. */
  private async writeWithOwnerLeft(
    request: IContentRequest,
    step: IMemberStep,
    statements: readonly IStatusStatement[],
  ): Promise<void> {
    try {
      await this.write(request, step, statements);
    } catch (error) {
      const isLast = isOnlyOwner(await this.members.listMembers(), step.id);
      this.assertNotReason(error, isLast, MemberChangeRefusal.lastOwner);
      throw error;
    }
  }

  private write(
    { change }: IContentRequest,
    { action, id, isNew = false, role, names, endedKeyIds = [] }: IMemberStep,
    statements: readonly IStatusStatement[],
  ): Promise<IChangeRecord> {
    const logged: IChange = {
      ...change,
      action,
      target: { kind: ChangeTargetKind.member, id, isNew },
      writtenTexts: [
        ...(role === undefined ? [] : [{ name: 'role', text: role }]),
        ...(names === undefined ? [] : toNameTexts(names)),
        ...(endedKeyIds.length === 0 ? [] : [{ name: 'endedKeys', text: endedKeyIds.join(', ') }]),
      ],
    };
    return this.store.outsideWrites.writeLogged(logged, statements);
  }

  /** Raises the refusal when its reason holds and it is the write that failed: an error with words of its own keeps them. */
  private assertNotReason(error: unknown, isReason: boolean, refusal: MemberChangeRefusal): void {
    if (isReason && !(error instanceof DomainException)) {
      throw new MemberChangeRefusedException(refusal);
    }
  }
}

/**
 * Writes a new name down for the change log.
 *
 * @param names - the new name, and the one before.
 * @returns both, by the names under which the log finds them.
 */
export function toNameTexts({ name, oldName }: IMemberNames): readonly IChangeText[] {
  return [
    { name: 'name', text: name },
    { name: 'oldName', text: oldName },
  ];
}
