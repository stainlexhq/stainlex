import { ApiKeyScope } from '../enums/api-key-scope.enum.js';
import { MemberChangeRefusal } from '../enums/member-change-refusal.enum.js';
import { MemberRole } from '../enums/member-role.enum.js';

/** What an owner is told when a change to a person is not made. */
export const memberChangeRefusalWords: Readonly<Record<MemberChangeRefusal, string>> = {
  [MemberChangeRefusal.lastOwner]:
    'This is the only one. Make somebody else an owner first, then try again.',
  [MemberChangeRefusal.emailTaken]: 'Somebody with this address is here already.',
};

/** What each role may do, for whoever gives one (F50, design part 2 §9.3); the name of the role goes before it. */
export const roleRights: Readonly<Record<MemberRole, string>> = {
  [MemberRole.viewer]: 'sees everything but the addresses of subscribers.',
  [MemberRole.editor]: 'also writes incidents and downtime, and changes components.',
  [MemberRole.owner]: 'also people, keys, the look and the settings.',
};

/** What an owner calls each scope of a key. */
export const scopeLabels: Readonly<Record<ApiKeyScope, string>> = {
  [ApiKeyScope.read]: 'Read',
  [ApiKeyScope.write]: 'Write',
  [ApiKeyScope.admin]: 'Admin',
};

/** The words of the screens "People and keys" and "Your account" (F50, design appendix §D, screen 7). */
export const peopleWords = {
  title: 'People and keys',
  people: 'People',
  you: '(you)',
  switchedOff: 'Switched off',
  daysAreIn: (zone: string): string => `Days are in ${zone}.`,
  signInAgain: {
    title: 'You signed in more than an hour ago.',
    link: 'Sign in again',
    end: 'to change anything here. You come back to this page.',
  },
  errors: {
    name: 'Write a name.',
    email: 'This is not an email address. Write it like name@example.com.',
    choice: 'Choose one.',
  },
  person: {
    addLink: 'Add a person',
    add: 'Add a person',
    name: 'Name',
    email: 'Email',
    emailHint: 'The one they sign in with.',
    emailHintMicrosoft:
      'The one they sign in with. Microsoft does not vouch for it: who comes in that way is a new viewer, and you change the role then.',
    role: 'What they may do',
    addConsequence: 'No email is sent. Tell them to sign in at',
    addButton: 'Add person',
    changeRoleConsequence: 'It counts from their next click.',
    changeRoleButton: 'Change role',
    onlyOwner:
      'This is the only owner, so the role stays. Make somebody else an owner first, then you can change it.',
    account: 'Account',
    rename: 'Change the name',
    renameButton: 'Save name',
    signsInWith: 'Signs in with',
    noMethod: 'Nothing yet.',
    noMethodYet: 'Nothing yet. The first sign-in with this email makes the account theirs.',
    noMethodNoEmail: 'Nothing. Only a link from the server lets them in.',
    lastSignIn: 'Last sign-in',
    never: 'Not yet',
    since: 'Added',
    noEmail: 'No email known',
    access: 'Access',
    endSessions: 'Sign out everywhere',
    endSessionsText: 'Ends their sessions on every device at once. They can sign in again.',
    switchOff: 'Switch off',
    switchOffText: 'Signs them out at once, and they cannot sign in until you let them back in.',
    endOneKey: 'Also end the API key they made',
    endKeys: (count: number): string => `Also end the ${String(count)} API keys they made`,
    endKeysBeyondRole: 'Also end the API keys they made that can do more than the new role',
    letBackIn: 'Let back in',
    letBackInText: 'They get their role back, and sign in anew.',
  },
  key: {
    title: 'API keys',
    none: 'There is no key.',
    endedKeys: 'Keys that are over',
    make: 'Make an API key',
    makeLink: 'Make a key',
    name: 'What it is for',
    nameHint: 'Such as the name of the script that uses it.',
    scope: 'What it may do',
    scopeHint:
      'Read only looks. Write also changes incidents, downtime and components. Admin also does what only an owner may. Give an agent Write, never Admin.',
    lifetime: 'Ends in',
    lifetimes: { 30: '30 days', 90: '90 days', 365: '1 year' },
    makeConsequence: 'The key is shown once, on the next page.',
    makeButton: 'Make key',
    madeTitle: 'The key was made.',
    madeText: 'Copy it now. Nobody can show it again.',
    keyHint: 'Keep it where your script keeps its secrets, and in no file that others read.',
    againTitle: 'This key was made already.',
    againText:
      'It was shown once, and nobody can show it again. If you did not copy it, end it and make another one.',
    end: 'End this key',
    limited: {
      [MemberRole.viewer]: 'Does no more than a viewer may: who made it is one now.',
      [MemberRole.editor]: 'Does no more than an editor may: who made it is one now.',
      [MemberRole.owner]: '',
    },
    endText: 'What uses it stops working at once. It cannot be brought back.',
    endButton: 'End it',
    endedTitle: 'The key was ended.',
  },
  own: {
    title: 'Your account',
    ways: 'Ways to sign in',
    none: 'No sign-in provider is set up. A link from the server lets you in.',
    link: 'If none of these works, a link from the server lets you in.',
    emailLink: 'Link by email',
    emailLinkWorks: 'Works',
    emailLinkNotForYou: 'Only for people who sign in no other way.',
    emailLinkNoEmail: 'Needs an email address, and none is known of you.',
    add: 'Add',
    added: 'Added',
    off: 'Not set up here any more',
    renamedMessage: {
      title: 'Saved.',
      text: 'Everybody sees your new name, also in the change log.',
    },
    addedMessage: { title: 'Added.', text: 'You can sign in this way from now on.' },
    you: 'You',
    role: 'Role',
    noEmail: 'None known',
  },
  /** Said when a form was sent again with something else in it. */
  formUsed: {
    title: 'Nothing was changed.',
    text: 'This form was sent before with something else in it. Here is a new one.',
  },
  notChanged: 'The page needs an owner.',
} as const;

/** What a screen says after it did something, by the word in its address; the person's name goes before it. */
export const peopleDoneWords: ReadonlyMap<string, string> = new Map([
  ['add', 'was added.'],
  ['rename', 'is the name now.'],
  ['changeRole', 'has a new role.'],
  [
    'changeRoleWithKeys',
    'has this role now, and the API keys they made that could do more than that have ended.',
  ],
  ['switchOff', 'was switched off, and is signed out everywhere.'],
  [
    'switchOffWithKeys',
    'was switched off and is signed out everywhere, and the API keys they made have ended.',
  ],
  ['letBackIn', 'can sign in again.'],
  ['endSessions', 'is signed out everywhere.'],
]);
