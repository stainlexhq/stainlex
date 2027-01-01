---
title: Sign in to the status page admin
description: "Let your team sign in to the admin of your stainlex status page with Google, GitHub, Microsoft, Okta or any OpenID Connect provider, with a link by email, or with a link from the server when nothing else works."
order: 16
group: Guides
---

# Sign in to the status page admin

A [link from the server](#when-nothing-else-works) always lets you in. Beside it, your team can sign in with Google, GitHub, Microsoft, Okta or any other OpenID Connect provider, or with a link by email. Turn on as many as you like.

**No outside person has reviewed the security of the sign-in yet.** Read [what to do until then](status-page-hosting.md#before-you-put-the-admin-on-the-internet).

What this page says about the providers comes from their documentation, read on 2026-12-29. No app was made at any of them for it.

## How it works with every provider

1. Make an app at the provider. It asks for the address to return to. That is your `adminUrl`, then `/sign-in/`, the provider's name in `status.yml` and `/return`, such as `https://status-admin.example.net/sign-in/google/return`. It must match to the letter.
2. Write the provider into `status.yml`, as below.
3. Put the client secret into `.env`, under the name that `status.yml` gives:

   ```text
   GOOGLE_CLIENT_SECRET=the-secret-you-got
   ```

4. Start the admin again:

   ```sh
   docker compose up -d --force-recreate status
   ```

The sign-in screen then has a button for the provider. If it does not, `docker compose logs status` says why.

## Who may do what

| Role | May |
|---|---|
| Viewer | see everything |
| Editor | also write incidents and downtime, and change components |
| Owner | also manage people and keys, the look and the settings |

- **Somebody new comes in as a viewer.** With `newMembers: editor` in the provider's settings they come in as an editor. Use that only where everybody whom the provider lets in may write to your readers.
- **Add people before you need them.** An owner adds them under **People and keys**, with their email address and a role. No email is sent, so tell them where to sign in. At their first sign-in they are recognised by that address, once, and only if the provider has verified it. Without such an address they get a new account, with the role of `newMembers`.
- **After that, a person is known by the provider's own id for them.** A new email address changes nothing.
- **To sign in a second way,** open your own name in the admin and add it under **Ways to sign in**.
- **An API key never does more than the person who made it.** When you give somebody a lower role, the form also ends their keys that can do more, unless you take the tick away. Such a key then does only what the new role may.
- A session lasts 7 days. Somebody who leaves your company cannot start a new one at your provider, but an open one goes on until then. An owner ends it at once with **Switch off** or **Sign out everywhere**.
- People, keys and settings need a sign-in from the last hour.

## Google

It lets in the people of one Google Workspace domain.

1. In the Google Cloud console, [make a client](https://developers.google.com/identity/openid-connect/openid-connect) for a web application. Its redirect URI ends in `/sign-in/google/return`.
2. If your project belongs to your organisation, set its audience to [Internal](https://support.google.com/cloud/answer/15549945).
3. Write the settings:

```yaml
signIn:
  google:
    domain: example.com
    clientId: "…"
    clientSecret: "{{env.GOOGLE_CLIENT_SECRET}}"
```

A private Google account is refused, also one that was made with an address of your domain.

## GitHub

It lets in the members of one GitHub organisation, or of one team in it.

The organisation must own the app. New organisations block OAuth apps that belong to somebody else, and let in [the ones they own](https://docs.github.com/en/organizations/managing-oauth-access-to-your-organizations-data/about-oauth-app-access-restrictions).

1. As an owner of the organisation, open the settings **of the organisation**, not your own, and there the developer settings for OAuth apps.
2. Make a new OAuth app. Its homepage is your `publicUrl`. Its authorization callback URL is your `adminUrl` with `/sign-in/github/return` after it.
3. Make a client secret, and give it to the host as an environment variable.
4. Write the settings:

```yaml
signIn:
  github:
    organisation: acme
    team: on-call # optional
    clientId: "…"
    clientSecret: "{{env.GITHUB_CLIENT_SECRET}}"
    newMembers: editor # optional; viewer without it
```

Write the organisation and the team as they are in their addresses on GitHub: `on-call` for a team called "On call".

Who gets in:

- Only **active** members. A person who was invited and has not accepted is refused, and so is a billing manager.
- With `team`, only the members of that team. GitHub counts [the members of its child teams](https://docs.github.com/en/rest/teams/members) too.

**If you rename the organisation, change `organisation` at once.** GitHub gives [the old name](https://docs.github.com/en/organizations/managing-organization-settings/renaming-an-organization) to whoever asks for it, and their members could then sign in.

### What GitHub shows the person

At the first sign-in GitHub asks the person to authorize the app. It names the app and lists what it asks for, two [scopes](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps):

| Scope | What it lets the app read | Why |
|---|---|---|
| `read:org` | the person's organisations and teams | to see that they are an active member. It is the smallest scope that shows a private membership. It covers **all** their organisations, because GitHub has no scope for one; the status page asks about yours only |
| `user:email` | [their email addresses](https://docs.github.com/en/rest/users/emails), private ones too | to recognise somebody whom an owner added by email, or who already signs in another way. Only the verified primary address is used |

The app cannot read private code, and cannot change anything. The status page uses the access once, during the sign-in, and does not keep it. If the addresses cannot be read, the sign-in stops and the person is asked to try again, so that nobody whom an owner added gets a second account.

## Microsoft

It lets in the people of one Microsoft Entra directory, guests included.

1. In the Microsoft Entra admin center, [register an app](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app) for a **single tenant**. Copy the application (client) ID and the directory (tenant) ID.
2. Under **Authentication**, [add a redirect URI](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-redirect-uri) for **Web**. It ends in `/sign-in/microsoft/return`.
3. Under **Certificates & secrets**, [add a client secret](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-credentials), and copy its **Value**. It ends after two years at most, so write the day into your calendar.
4. Write the settings:

```yaml
signIn:
  microsoft:
    tenantId: "00000000-0000-0000-0000-000000000000"
    clientId: "…"
    clientSecret: "{{env.MICROSOFT_CLIENT_SECRET}}"
```

`common`, `organizations` and `consumers` are refused as the `tenantId`, because they would let strangers in.

**Microsoft does not vouch for email addresses,** so nobody is recognised by theirs. Whoever comes in this way for the first time is a new person, with the role of `newMembers`. An owner then changes the role. Somebody who signs in another way already adds Microsoft under **Ways to sign in**.

## Okta, or any other OpenID Connect provider

It lets in everybody whom the provider lets into the app, so choose there who that is.

1. Make a web application with the authorization code flow and a client secret. In Okta that is [an app integration](https://help.okta.com/en-us/content/topics/apps/apps_app_integration_wizard_oidc.htm) of the kind **OIDC - OpenID Connect**, **Web Application**. Its redirect URI ends in `/sign-in/oidc/return`.
2. Assign the people or the groups who may sign in.
3. Write the settings. `name` is what the button says, and `issuer` is the address by which the provider calls itself:

```yaml
signIn:
  oidc:
    name: Okta
    issuer: https://acme.okta.com
    clientId: "…"
    clientSecret: "{{env.OKTA_CLIENT_SECRET}}"
```

Google's issuer is refused here, and so are the ones that Microsoft's customers share, because they let in anybody. Use `google` and `microsoft` for these.

## A link by email

It is for people whom an owner has added, and who use no provider. A mailbox is a weaker proof than a provider, so whoever signs in with a provider gets no link.

```yaml
signIn:
  emailLink: true
email:
  smtpUrl: "{{env.SMTP_URL}}"
  from: Acme status <status@example.com>
```

`SMTP_URL` looks like `smtps://user:password@smtp.example.com`. The server must offer TLS.

- The link works once, for 15 minutes, and only in the browser that asked for it. It opens a page with a button, and only the button signs in.
- The screen says the same for every address, so nobody learns who is on your team. If no mail comes, check under **People and keys** that the address is there and that the person signs in no other way. Then look at the log of the server.
- You can ask for five links an hour for one address, and a mailbox gets 20 an hour at most. If somebody else uses those up, a browser in which you have signed in during the last half year still gets five an hour. In any other browser, use a provider or a [link from the server](#when-nothing-else-works).

## When nothing else works

If your provider or your mail is down, or nobody has signed in yet, make a link on the server, in the folder of your `compose.yml`:

```sh
$ docker compose exec status stainlex status sign-in-link --email ada@example.com
Open this address in a browser to sign in. Role: owner. It works once, for 15 minutes.
https://status-admin.example.net/sign-in/link/Zk3vT0c4mYw1RrJ8uQe6XbN5sHdL2aPf9GiKo7VtCxE
```

It needs no provider, no mail and no network. The first person becomes the owner. Somebody who is known keeps their role. For anybody new, say what they may do:

```sh
$ docker compose exec status stainlex status sign-in-link --email grace@example.com --role editor
```

Whoever has the link can sign in with it, so do not put it in a chat. Home shows who came in this way. Try it once before you need it, and make sure that more than one person can open a terminal on the server. The [reference](../commands/status-sign-in-link.md) has every rule.

## When it does not work

| What you see | What to do |
|---|---|
| There is no button for the provider | Its settings are wrong or its secret is not set. The log of the server names the setting |
| GitHub does not show you as a member | The person is not an active member of the organisation or the team: check that they accepted the invitation. Or the app belongs to somebody else: make one that the organisation owns, and change `clientId` and the secret |
| This account may not sign in here | It is not an account of your domain or directory |
| You already have an account | Sign in the way you did before. Then add the new one under **Ways to sign in** |
| An owner has to look first | The page was [restored from a backup](status-page-care.md#bring-a-backup-back). Only owners get in, and no API key works, until one of them has pressed **I have looked. Go on** on Home |
| Your account here is switched off | An owner lets the person back in under **People and keys** |
| The answer of the sign-in provider could not be trusted | If it happens to everybody, the client secret is wrong, ended or was deleted. Make a new one |
| The sign-in provider does not answer | Try again in a minute, or use a [link from the server](#when-nothing-else-works) |
| You signed in, and are asked to sign in again | The admin is open over plain `http`. Use its `https` address. On a laptop, use another browser than Safari |

## See also

- [Host your status page](status-page-hosting.md)
- [`status sign-in-link`](../commands/status-sign-in-link.md) and [`status schema`](../commands/status-schema.md)
