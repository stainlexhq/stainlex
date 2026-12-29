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
- Somebody whom an owner added by email is recognised once, by their **primary** email address at GitHub, and only if GitHub has verified it. Without such an address they get a new account, with the role of `newMembers`.

**If you rename the organisation, change `organisation` at once.** GitHub gives [the old name](https://docs.github.com/en/organizations/managing-organization-settings/renaming-an-organization) to whoever asks for it, and their members could then sign in.

## What GitHub shows the person

At the first sign-in GitHub asks the person to authorize the app. It names the app and lists what it asks for, two [scopes](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps):

| Scope | What it lets the app read | Why |
|---|---|---|
| `read:org` | the person's organisations and teams | to see that they are an active member. It is the smallest scope that shows a private membership. It covers **all** their organisations, because GitHub has no scope for one; the status page asks about yours only |
| `user:email` | [their email addresses](https://docs.github.com/en/rest/users/emails), private ones too | to recognise somebody whom an owner added by email, or who already signs in another way. Only the verified primary address is used |

The app cannot read private code, and cannot change anything. The status page uses the access once, during the sign-in, and does not keep it. If the addresses cannot be read, the sign-in stops and the person is asked to try again, so that nobody whom an owner added gets a second account.

## When it does not work

| What you see | What to do |
|---|---|
| The organisation does not let this app see its members | The app belongs to a person or to another organisation. Make one that the organisation owns, and change `clientId` and the secret |
| This account may not sign in here | The person is not an active member of the organisation or the team, or took the access away. Check that they accepted the invitation |
| The answer of the sign-in provider could not be trusted | If it happens to everybody, the client secret is wrong or was deleted. Make a new one |
