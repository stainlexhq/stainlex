import type { IPeopleScreensSources } from './interfaces/i-people-screens-sources.js';
import type { Route } from './interfaces/i-route.js';
import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
import { ApiKeyContentService } from './services/api-key-content.service.js';
import { ApiKeyService } from './services/api-key.service.js';
import { ChangeFormService } from './services/change-form.service.js';
import { MemberChangeService } from './services/member-change.service.js';
import { OwnAccountScreenService } from './services/own-account-screen.service.js';
import { PeopleContentService } from './services/people-content.service.js';
import { PeopleScreenService } from './services/people-screen.service.js';

/**
 * Builds the screens of the people, the keys and one's own account (F50, design appendix §D, screen 7).
 *
 * @param sources - what the host and the other screens have.
 * @param parts - what the whole module is built from.
 * @returns their lines for the route table.
 */
export function createPeopleRoutes(
  sources: IPeopleScreensSources,
  parts: IStatusServerModuleParts,
): readonly Route[] {
  const { store, adminUrl, sessions, pages, members, forms, signInScreen } = sources;
  const changeForms = new ChangeFormService(parts.random);
  const memberChanges = new MemberChangeService(store, members, sessions, parts);
  const people = new PeopleScreenService({
    pages,
    members,
    memberChanges,
    keys: new ApiKeyService(store, parts),
    changeForms,
    peopleContent: new PeopleContentService(forms, changeForms, signInScreen.providers, adminUrl),
    keyContent: new ApiKeyContentService(forms, changeForms),
    clock: parts.clock,
  });
  const ownAccount = new OwnAccountScreenService({ ...sources, changeForms, memberChanges });
  return [...people.buildRoutes(), ...ownAccount.buildRoutes()];
}
