---
title: Sign in to the status page admin with GitHub
description: "Let the active members of one GitHub organisation, or of one team in it, sign in to the admin of your stainlex status page: the OAuth app, the settings, and what GitHub shows them."
order: 14
group: Guides
---

# Sign in to the status page admin with GitHub

The admin of a status page can let in the members of one GitHub organisation, or of one team in it. Facts about GitHub on this page come from its documentation, read on 2026-12-29.

## Make the app

The organisation must own the app. New organisations block OAuth apps that belong to somebody else, and let in [the ones they own](https://docs.github.com/en/organizations/managing-oauth-access-to-your-organizations-data/about-oauth-app-access-restrictions).

1. As an owner of the organisation, open the settings **of the organisation**, not your own, and there the developer settings for OAuth apps.
2. Make a new OAuth app. Its homepage is your `publicUrl`. Its authorization callback URL is your `adminUrl` with `/sign-in/github/return` after it.
3. Make a client secret, and give it to the host as an environment variable.

## Write the settings

```yaml
signIn:
  github:
    organisation: acme
    team: on-call # optional
    clientId: "…"
    clientSecret: "{{env.GITHUB_CLIENT_SECRET}}"
    newMembers: editor # optional; reader without it
```

Write the organisation and the team as they are in their addresses on GitHub: `on-call` for a team called "On call".

## Who gets in

- Only **active** members. A person who was invited and has not accepted is refused, and so is a billing manager.
- With `team`, only the members of that team. GitHub counts [the members of its child teams](https://docs.github.com/en/rest/teams/members) too.
- A person is known by the number that GitHub gives them, so a new login or email address changes nothing.
- No email address is taken from GitHub. So somebody whom an owner added by email is not recognised when they come in with GitHub: they get a new account, with the role of `newMembers`.

**If you rename the organisation, change `organisation` at once.** GitHub gives [the old name](https://docs.github.com/en/organizations/managing-organization-settings/renaming-an-organization) to whoever asks for it, and their members could then sign in.

## What GitHub shows the person

At the first sign-in GitHub asks the person to authorize the app. It names the app and lists what it asks for: to read organisation and team membership, and nothing else. This is the scope [`read:org`](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps), the smallest that shows a private membership. It covers **all** organisations of the person, because GitHub has no scope for one. The status page asks about yours only.

The app cannot read code or private email addresses, and cannot change anything. The status page uses the access once, during the sign-in, and does not keep it.

## When it does not work

| What you see | What to do |
|---|---|
| The organisation does not let this app see its members | The app belongs to a person or to another organisation. Make one that the organisation owns, and change `clientId` and the secret |
| This account may not sign in here | The person is not an active member of the organisation or the team, or took the access away. Check that they accepted the invitation |
| The answer of the sign-in provider could not be trusted | If it happens to everybody, the client secret is wrong or was deleted. Make a new one |
