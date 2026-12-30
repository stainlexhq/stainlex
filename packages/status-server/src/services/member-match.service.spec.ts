import { type IStatusStore, NewMemberRole } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MemberRole } from '../enums/member-role.enum.js';
import type { ISignInIdentity } from '../interfaces/i-sign-in-identity.js';
import { random, SignInWorld } from '../test-support/sign-in-world.spec-support.js';
import { MemberMatchService } from './member-match.service.js';
import { MemberService } from './member.service.js';

const googleIssuer = 'https://accounts.google.com';
const oktaIssuer = 'https://acme.okta.example.com';

let world: SignInWorld;
let matches: MemberMatchService;
let otherServer: MemberMatchService;

beforeEach(async () => {
  world = await SignInWorld.open();
  matches = createMatches(world.store);
  otherServer = createMatches(world.secondStore);
});

afterEach(async () => {
  await world.close();
});

/** @returns the matching of one server. */
function createMatches(store: IStatusStore): MemberMatchService {
  return new MemberMatchService(
    store,
    new MemberService(store.reader, random),
    world.clock,
    random,
  );
}

/** @returns Anna at Google, with parts replaced. */
function describeIdentity(parts: Partial<ISignInIdentity> = {}): ISignInIdentity {
  return {
    issuer: googleIssuer,
    subject: 'anna-1',
    name: 'Anna',
    email: 'anna@example.com',
    ...parts,
  };
}

/** Signs in with the default role for a new person. */
function match(parts: Partial<ISignInIdentity> = {}): Promise<string> {
  return matches.match(describeIdentity(parts), NewMemberRole.viewer);
}

/** @returns whose the ways to sign in are, and where from. */
async function listMethods(): Promise<string[]> {
  const rows = await world.readTable('memberIdentity');
  return rows.map(({ memberId, issuer }) => `${String(memberId)} ${String(issuer)}`).sort();
}

/** @returns the change log: who, and what. */
async function listActions(): Promise<string[]> {
  const rows = await world.readTable('change');
  return rows
    .map(({ actorId, targetId, action }) => {
      expect(actorId).toBe(targetId);
      return `${String(actorId)} ${String(action)}`;
    })
    .sort();
}

describe('MemberMatchService (F50, task 1756)', () => {
  it('makes no second person for a known email from a second provider', async () => {
    await match();

    for (const email of ['anna@example.com', 'ANNA@example.com']) {
      await expect(
        match({ issuer: oktaIssuer, subject: 'okta-1', email }),
        email,
      ).rejects.toMatchObject({ refusal: 'knownByAnotherMethod' });
    }
    expect(await world.readTable('member')).toHaveLength(1);
    expect(await listMethods()).toHaveLength(1);
  });

  it('knows a person by issuer and subject, whatever their address is now', async () => {
    const memberId = await match();
    await world.addMember({ id: 'boss', email: 'boss@example.com', role: 'owner' });

    expect(await match({ email: 'boss@example.com', name: 'The boss' })).toBe(memberId);
    expect(await match({ email: null })).toBe(memberId);
    expect(await listMethods()).toEqual([`${memberId} ${googleIssuer}`]);
  });

  it('takes the same subject of another issuer for somebody else', async () => {
    const atGoogle = await match({ email: null });
    const atOkta = await match({ email: null, issuer: oktaIssuer });

    expect(atOkta).not.toBe(atGoogle);
  });

  it('gives an added person their first method by a verified email, once', async () => {
    await world.addMember({ id: 'anna', email: 'Anna@Example.com', role: 'owner' });

    expect(await match()).toBe('anna');
    expect(await match()).toBe('anna');
    await expect(match({ subject: 'anna-2' })).rejects.toMatchObject({
      refusal: 'knownByAnotherMethod',
    });
    expect(await listMethods()).toEqual([`anna ${googleIssuer}`]);
  });

  it('takes the name of the provider for somebody who is called after their mailbox, once', async () => {
    const host = { id: 'host-made', role: MemberRole.owner, isUnchanged: false } as const;
    const members = new MemberService(world.store.reader, random);
    const statement = members.toSaveStatement({ ...host, email: 'anna@example.com' }, 0);
    await world.store.outsideWrites.write([statement]);

    expect(await match({ name: 'Anna Berg' })).toBe('host-made');
    await matches.addMethod(describeIdentity({ issuer: oktaIssuer, name: 'A. Berg' }), 'host-made');

    const people = await world.readTable('member');
    expect(people.find(({ id }) => id === 'host-made')?.name).toBe('Anna Berg');
  });

  it('gives nobody an added person without a verified email', async () => {
    await world.addMember({ id: 'anna', email: 'anna@example.com', role: 'owner' });

    const memberId = await match({ email: null });

    expect(memberId).not.toBe('anna');
    expect(await world.readTable('member')).toContainEqual(
      expect.objectContaining({ id: memberId, role: 'viewer', email: null }),
    );
  });

  it('does not take a letter of another alphabet for a Latin one', async () => {
    await world.addMember({ id: 'mike', email: 'mike@example.com', role: 'owner' });

    // The sign for Kelvin, which JavaScript turns into the letter k.
    expect(await match({ email: 'mi\u212Ae@example.com' })).not.toBe('mike');
    expect(await listMethods()).not.toContain(`mike ${googleIssuer}`);
  });

  it('gives a new person the role of the provider, and no other role later', async () => {
    const memberId = await match();
    await matches.match(describeIdentity(), NewMemberRole.editor);

    expect(await world.readTable('member')).toEqual([
      expect.objectContaining({ id: memberId, name: 'Anna', role: 'viewer' }),
    ]);
  });

  it('refuses a disabled person by their method and by their email', async () => {
    await world.addMember({ id: 'gone', isDisabled: true, identity: [googleIssuer, 'gone-1'] });
    await world.addMember({ id: 'left', isDisabled: true, email: 'left@example.com' });
    const disabled = { refusal: 'memberDisabled' };

    await expect(match({ subject: 'gone-1' })).rejects.toMatchObject(disabled);
    await expect(match({ email: 'left@example.com' })).rejects.toMatchObject(disabled);
    expect(await world.readTable('member')).toHaveLength(2);
  });

  it('gives an added person to one of two sign-ins at the same moment', async () => {
    await world.addMember({ id: 'anna', email: 'anna@example.com', role: 'owner' });

    const answers = await Promise.allSettled([
      match(),
      otherServer.match(describeIdentity({ issuer: oktaIssuer }), NewMemberRole.viewer),
    ]);

    expect(answers.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await listMethods()).toHaveLength(1);
  });

  it('makes one person of two first sign-ins at the same moment', async () => {
    const [first, second] = await Promise.all([
      match(),
      otherServer.match(describeIdentity(), NewMemberRole.viewer),
    ]);

    expect(second).toBe(first);
    expect(await world.readTable('member')).toHaveLength(1);
  });

  it('makes one person of a sign-in without an address that came between', async () => {
    const identity = describeIdentity({ email: null });
    let otherId = '';
    const store = world.openInterruptedStore(async () => {
      otherId = await otherServer.match(identity, NewMemberRole.viewer);
    });

    expect(await createMatches(store).match(identity, NewMemberRole.viewer)).toBe(otherId);
    expect(await world.readTable('member')).toHaveLength(1);
    expect(await listActions()).toEqual([`${otherId} join`]);
  });

  it('refuses the second provider when the same new address came by another in between', async () => {
    const store = world.openInterruptedStore(() =>
      otherServer.match(describeIdentity({ issuer: oktaIssuer }), NewMemberRole.viewer),
    );

    await expect(
      createMatches(store).match(describeIdentity(), NewMemberRole.viewer),
    ).rejects.toMatchObject({ refusal: 'knownByAnotherMethod', knownIssuers: [oktaIssuer] });
    expect(await world.readTable('member')).toHaveLength(1);
  });

  it('links nobody who got a method, or was disabled, in between', async () => {
    await world.addMember({ id: 'anna', email: 'anna@example.com' });
    const withMethod = world.openInterruptedStore(() =>
      otherServer.match(describeIdentity({ issuer: oktaIssuer }), NewMemberRole.viewer),
    );
    await expect(
      createMatches(withMethod).match(describeIdentity(), NewMemberRole.viewer),
    ).rejects.toMatchObject({ refusal: 'knownByAnotherMethod' });

    await world.addMember({ id: 'ben', email: 'ben@example.com' });
    const disabled = world.openInterruptedStore(() => world.disableMember('ben'));
    await expect(
      createMatches(disabled).match(
        describeIdentity({ subject: 'ben-1', email: 'ben@example.com' }),
        NewMemberRole.viewer,
      ),
    ).rejects.toMatchObject({ refusal: 'memberDisabled' });
    expect(await listMethods()).toEqual([`anna ${oktaIssuer}`]);
  });

  it('writes new people and first methods into the change log, and no address', async () => {
    await world.addMember({ id: 'ben', email: 'ben@example.com' });
    const annaId = await match();
    await match();
    await match({ subject: 'ben-1', email: 'ben@example.com' });

    expect(await listActions()).toEqual([`${annaId} join`, 'ben addSignInMethod'].sort());
    expect(JSON.stringify(await world.readTable('change'))).not.toContain('@');
  });
});

describe('MemberMatchService, one more way to sign in (F50, task 1756)', () => {
  it('adds a method to the person who is signed in, and signs them in by it', async () => {
    const memberId = await match();
    const microsoft = { issuer: 'https://login.microsoftonline.com/t/v2.0', email: null };

    await matches.addMethod(describeIdentity(microsoft), memberId);
    await matches.addMethod(describeIdentity(microsoft), memberId);

    expect(await match(microsoft)).toBe(memberId);
    expect(await listMethods()).toHaveLength(2);
  });

  it('takes no method away from somebody else', async () => {
    const annaId = await match();
    await world.addMember({ id: 'boss', role: 'owner' });

    await expect(matches.addMethod(describeIdentity(), 'boss')).rejects.toMatchObject({
      refusal: 'usedByAnotherMember',
    });
    expect(await match()).toBe(annaId);

    // Whether the other person is switched off is not for the one who asks to read.
    await world.addMember({ id: 'gone', isDisabled: true, identity: [googleIssuer, 'gone-1'] });
    await expect(
      matches.addMethod(describeIdentity({ subject: 'gone-1' }), annaId),
    ).rejects.toMatchObject({ refusal: 'usedByAnotherMember' });
  });

  it('adds nothing for a disabled person', async () => {
    await world.addMember({ id: 'gone', isDisabled: true });

    await expect(matches.addMethod(describeIdentity(), 'gone')).rejects.toMatchObject({
      refusal: 'memberDisabled',
    });
    expect(await listMethods()).toEqual([]);
  });
});
