# Changelog

## [0.6.0](https://github.com/stainlexhq/stainlex/compare/v0.5.1...v0.6.0) (2027-01-02)

The status page that you host yourself now sends status updates by email, and takes over your page from Atlassian Statuspage.

**Which part concerns you?**

- **You only build SDKs:** read [SDKs](#sdks). Nothing in your `stainlex.yml` has to change. If you run stainlex with `--fail-on warning` or `--fail-on note`, a run that passed can fail now.
- **You gave out an MCP server:** build it again with this version. Read [Security](#-security).
- **You run a status page from 0.5:** read [Upgrade from 0.5](#upgrade-from-05) before you pull the new image.
- **You are at Statuspage today:** read [New](#-new) and [What is open](#what-is-open).

### Upgrade from 0.5

1. **Make a backup.** Then write `0.6` at both stainlex images in `compose.yml`, and run `docker compose pull` and `docker compose up -d`.
2. **On the same day, upgrade every computer that writes to the page with `--without-admin`:** `npm i -g @stainlex/cli@latest`. Version 0.6 writes `site.json` in version 3, which 0.5 cannot read. An older command stops with `Status/ModelTooNew` and writes nothing.

Your `status.yml` is read as before.

- **What the first start does to your database.** It keeps a copy beside it, `status.sqlite.schema-1`, and then adds tables. It deletes nothing of yours. The copy needs as much free space as the database has. A new, small page was back in about 5 seconds. A bigger database takes longer, because all of it is copied. If you come from 0.5.0, add about 4 seconds for 200 MB, to clear deleted text from the file. Your readers keep the page meanwhile, if it is in a bucket.
- **The way back.** If the first start fails, the database is as it was. Write the older version into `compose.yml` and start again. If 0.6 has started, you need the copy and one more step: delete `publish.json` in the store of the page. ⚠️ Everything written since the upgrade is then gone: incidents, updates and subscribers. [The steps](https://github.com/stainlexhq/stainlex/blob/v0.6.0/docs/cli/guides/status-page-care.md#go-back)
- **A second port, 8081, only if you want sign-ups.** Readers confirm, change and leave there. It opens once `subscriberUrl` is in `status.yml`. It must be public, also when your admin is behind a VPN. Without `subscriberUrl` nothing changes.
- **Nobody gets an email by the upgrade.** ⚠️ Once you have set the emails up, a script that calls the API tells your subscribers, unless it sends `"deliver_notifications": false`. In 0.5 that field was kept and did nothing.
- **Uptime figures can change a little.** Today now counts as a whole day in every figure, as at Statuspage. It counted only up to now. The figure of a component that is some days old can jump at midnight. The page `/uptime` leaves today out ([9ccedbb](https://github.com/stainlexhq/stainlex/commit/9ccedbbcdf458f6d19104bc6c902f19cfa4df00c))
- **While a component is down, its uptime moves every 15 minutes,** not every minute. When the outage is over, the figure is exact. Your updates are published at once, as before ([0f5c10f](https://github.com/stainlexhq/stainlex/commit/0f5c10fc42705da8c5dcb52f3d26f19b50545657))

### ✨ New

- 📬 **Status updates by email.** Readers sign up on your page for status updates about your company, for all of it or for some components. They confirm with a button, and leave with one click. The emails go out through your own mail server or provider, from your own address. Nobody can sign up before a test email has shown that leaving with one click works. The form says how many people will be told before you publish, and the incident shows how many were. [Status updates by email](https://github.com/stainlexhq/stainlex/blob/v0.6.0/docs/cli/guides/status-page-email.md) ([013eaee](https://github.com/stainlexhq/stainlex/commit/013eaeebe5b8693b9f43a5c2091c7e93ba2aef09)) ([394497b](https://github.com/stainlexhq/stainlex/commit/394497b730daee62a76c46db063f88e7b0155d6f)) ([bdac60e](https://github.com/stainlexhq/stainlex/commit/bdac60efae43bb3b5fda02fe455617435c4288bf))
- 📦 **Move from Atlassian Statuspage,** in the admin under **Import**, or with `stainlex status import statuspage`. You first see what comes over, what waits for a later version and what stays. Then it brings settings, logo, components, uptime, incidents, planned downtime, postmortems, templates and email subscribers. The import itself sends nobody anything. Import again on the day you switch: it brings what is new and leaves alone what you changed here. Your key is never stored. [Move from Statuspage](https://github.com/stainlexhq/stainlex/blob/v0.6.0/docs/cli/quickstarts/migrate-from-statuspage.md) ([0f96211](https://github.com/stainlexhq/stainlex/commit/0f96211a7a9545ece966a347b0af0cfcde6c2515)) ([72715bf](https://github.com/stainlexhq/stainlex/commit/72715bf43ea12db9b49a53ed4b734766070adf17))
- 📄 **Subscribers from a CSV file,** with `stainlex status subscribers import`. Whoever has no proof that they agreed is asked once by email, and gets nothing else before they say yes. [The columns](https://github.com/stainlexhq/stainlex/blob/v0.6.0/docs/cli/commands/status-subscribers-import.md) ([eee2522](https://github.com/stainlexhq/stainlex/commit/eee2522ef3e1b54bdd886aeb21706c8c80ebfa33))
- 🧭 **Status hub.** Your page can list other status pages, each with its state: your own products, or the services you depend on. A page that gives no answer for five minutes says "No information", never "Operational". [Status hub](https://github.com/stainlexhq/stainlex/blob/v0.6.0/docs/cli/guides/status-page-hub.md) ([4fad22a](https://github.com/stainlexhq/stainlex/commit/4fad22ab39bd7cb21dda1b1e5b58999a73fc0193)) ([c2e2e91](https://github.com/stainlexhq/stainlex/commit/c2e2e918305eae0959842533932453358c937b06))
- 📝 **Templates and postmortems.** A template fills in the form of an incident or of planned downtime, and publishes nothing. A postmortem stands on a resolved incident, in the feeds and in the JSON, and you can take it back ([7ea4477](https://github.com/stainlexhq/stainlex/commit/7ea44775c08852d0ebba79fece57c425b39c92f7)) ([0608815](https://github.com/stainlexhq/stainlex/commit/06088159df79619cd735e35c162f0a96d1681557))
- 🎨 **One colour of your own** for links, buttons and emails. The line "Powered by stainlex" can be hidden ([b9d03c4](https://github.com/stainlexhq/stainlex/commit/b9d03c4ef94dcadc19577bbffddf8744650d2c65))
- 🔌 **The API** lists, adds, changes and deletes subscribers, for a key with the scope Admin. Whoever it adds is asked to confirm ([204e3b4](https://github.com/stainlexhq/stainlex/commit/204e3b4a64e97094e4975009bd59d8e1091951e3))

### 🔒 Security

Update if you run a status page from 0.5, and if you gave out an MCP server with the tool `execute`. We know of nobody who was harmed by these faults.

**Status page**

* **Edited text:** after you corrected an update, the older text could still be read in your store for up to 24 hours. It now goes at once ([c39d40b](https://github.com/stainlexhq/stainlex/commit/c39d40b2e704408dd91e0b0a2eebdb6e58fc9791))
* **Changes by others:** when somebody changes files of your page with the key of your store, the log and your team's alerts usually say so, at most once an hour. Before, they were put back and nobody was told ([62eed82](https://github.com/stainlexhq/stainlex/commit/62eed8278ffe562016d0fd051dcaab287f8893c7))
* **Sign-in emails:** a browser that you have signed in with keeps sign-in emails of its own, so others cannot use them up ([d20f0a2](https://github.com/stainlexhq/stainlex/commit/d20f0a2aee550d5f481806e7841739280c9c9bd5))
* **Sign-up for emails:** in one day the form takes half as many sign-ups as `perDay` in `status.yml` allows, **and 50 if you have not set it.** So there are always emails left for an incident. Your team is told when the form pauses ([51ed563](https://github.com/stainlexhq/stainlex/commit/51ed563083aaaa15f6fe04caa55f9e226a1f2130))
* **Behind a CDN:** our guide left out a setting, so all your visitors shared one limit for signing in. ⚠️ **If a CDN or another proxy stands in front of the proxy in your `compose.yml`, you have to add its addresses yourself:** `status init` never changes your files. [The lines](https://github.com/stainlexhq/stainlex/blob/v0.6.0/docs/cli/guides/status-page-hosting.md#behind-a-cdn-or-another-proxy). `status doctor` now warns you ([97f7c83](https://github.com/stainlexhq/stainlex/commit/97f7c83175c21503fc2e2a8a98770e6b86a44185))
* **Your own HTML, cookies, restore:** tags inside the title of a drawing are refused ([6c15ef5](https://github.com/stainlexhq/stainlex/commit/6c15ef5d1eea073b68f6879816eabe666ed70888)), the cookies are read more strictly ([fe834c8](https://github.com/stainlexhq/stainlex/commit/fe834c87a57e98a7ee152757d8d95d2e9c119e80)), and a restore checks emergency files like everything else ([50d8cbc](https://github.com/stainlexhq/stainlex/commit/50d8cbca923adac398eb9bea7c3c8524721612f4))

**MCP server.** ⚠️ **Build your MCP server again with 0.6.0 and publish it.** Servers that are already built do not change.

* **`execute`, methods you blocked:** some APIs read the method of a request from a field in its body. Such a field is now refused, as the tools for single methods did already for forms ([db8bc47](https://github.com/stainlexhq/stainlex/commit/db8bc473f504a72ff3484689c8a379df92be47ef)) ([9d16716](https://github.com/stainlexhq/stainlex/commit/9d167161da134181956a7265d56139f966549ee0))
* **`execute`, limits:** a request ends after 30 seconds, its answer included, so a longer download is cut off ([f04ed19](https://github.com/stainlexhq/stainlex/commit/f04ed1984fe89d075ca11d8218b3e0a34445e658)). The memory of the whole process is watched, and the code is stopped above about 1 GB ([168bfa1](https://github.com/stainlexhq/stainlex/commit/168bfa1fedb2999cc1bccc00e3154b993b810336))
* **`execute`, your API key:** it is hidden in compressed answers too ([fe22414](https://github.com/stainlexhq/stainlex/commit/fe22414e0037eb97826bc56d31664b8a109f0225))

### Bug Fixes

**Versions 0.5.0 and 0.5.1 have the faults of the status page in this list.**

* **status page, restore:** an outage that you set by hand after the backup was lost by a restore, so the uptime was too good. It now comes back from the public page. If the page does not show the uptime of a component, nobody can tell. Home names each component that it is unsure of ([2c2400b](https://github.com/stainlexhq/stainlex/commit/2c2400b48c1a385224352112b170c859f0a49275))
* **status page, restore:** planned downtime that you moved after the backup kept its old times inside. If these were over, it began and ended at once. It now begins and ends at its new times ([ee0d432](https://github.com/stainlexhq/stainlex/commit/ee0d432a4ede06cd7e81df1b90fd01af23a7fcc3))
* **status page, publishing:** a mail server that did not answer could hold up publishing for 30 seconds, when there was a message for your team. Publishing no longer waits for messages ([14eb10a](https://github.com/stainlexhq/stainlex/commit/14eb10a42f4dfea8ff01e8d81260cd2ac431685a))
* **status page, first publishing:** with many files and a slow store it took more than two minutes, and your team was told that it had failed, although it went on and ended well. In our test with 3,240 files and a slow store it now takes 70 seconds, not 249. The alert comes only when the store has given no answer for two minutes ([8174482](https://github.com/stainlexhq/stainlex/commit/8174482739bbb29f1a4ffc17a5021fd43bfbfc8a))
* **status page, writes during an outage:** the page was written again nearly every minute while a component was down, which costs money at your store. In our test with 10 components, one of them down for a day, that was 11,925 files. Now it is 2,313 ([0f5c10f](https://github.com/stainlexhq/stainlex/commit/0f5c10fc42705da8c5dcb52f3d26f19b50545657))

* **dependencies:** `js-yaml` is at 3.15.3 and 4.3.3, so `npm audit` no longer reports [GHSA-2xrw-5p2q-h55j](https://github.com/advisories/GHSA-2xrw-5p2q-h55j) ([a40762b](https://github.com/stainlexhq/stainlex/commit/a40762bcda318b12683dd0878118129f4868c10b))

### SDKs

Nothing changes until you build again. Then read the diff before you publish.

* **Go, `param_model`:** an SDK whose config sets it now compiles. The params model keeps the name you gave it, `CardParam` and not `CardParamParam` ([4b7d1ef](https://github.com/stainlexhq/stainlex/commit/4b7d1efbf2f92dd644a2e80e44bf7040dfe55979)) ([c18443a](https://github.com/stainlexhq/stainlex/commit/c18443ad1986930e39a98ae9da410dc7c5da8bbd))
* **Go and the CLI, `skip_test_reason`:** it now skips the generated test of a Go method and of a CLI command, as it did in TypeScript and Python ([2db06c8](https://github.com/stainlexhq/stainlex/commit/2db06c8fc6ed81042c8a15ee6fcc1ffee58a59da)) ([9bd66f6](https://github.com/stainlexhq/stainlex/commit/9bd66f65aad04203e3f0566ad04726715f37cbc7))
* **Go, generated tests:** they also send objects, lists, enums and dates. Before, such a value was left out, or its test was skipped. So more tests run than before ([29ec0aa](https://github.com/stainlexhq/stainlex/commit/29ec0aa685d4712f7907439191dcf91ca6fa98ca))
* **All SDKs, lists with `uniqueItems`:** the generated tests send different items when the list needs two or more. They sent the same item again. ⚠️ Where stainlex knows no different items, such as in a list of objects, it leaves the value out or skips the test, and says so with the warning `Test/ValueOmitted`. With `--fail-on warning` such a run now fails ([5e31c65](https://github.com/stainlexhq/stainlex/commit/5e31c65820a17c65d9cd9bdae43cd23b61db2aa8))
* **README examples:** a key inside an object that your API does not have, such as a misspelled one, is reported with `ReadmeExample/UnknownProperty`. It was dropped in silence. ⚠️ This is a note, so a run fails by it only with `--fail-on note` ([17b72e0](https://github.com/stainlexhq/stainlex/commit/17b72e012e418282ebc29e1ffd938af7a474ed9e))

### What is open

- **No outside person has reviewed the final code of this version for security.** AI agents wrote it, and automated tests check it. Until that is done, let only your team reach the admin, through a VPN or an identity proxy. [What to do](https://github.com/stainlexhq/stainlex/blob/v0.6.0/docs/cli/guides/status-page-hosting.md#before-you-put-the-admin-on-the-internet)
- **The same holds for the MCP server's `execute` tool.** We recommend that you [turn it off](https://github.com/stainlexhq/stainlex/blob/v0.6.0/docs/targets/mcp-server.md#turn-off-the-code-tool).
- **From 0.6 on, the server stores the email addresses of your subscribers,** if you set up emails or import them. Its backups hold them too, for up to 14 days after somebody has left. If you do not want that yet, leave `subscriberUrl` out and import nothing. Readers can still follow the page by RSS and Atom. [What is kept of whom](https://github.com/stainlexhq/stainlex/blob/v0.6.0/docs/cli/guides/status-page-privacy.md)
- **If the key of your store gets into other hands,** give the store a new one at once, and then look at your page. Somebody with the key can change the page or hinder publishing. The next release will notice more of such changes, and take them back.
- **What nobody has tried yet:** status updates through a real email provider, a move with real subscribers, and the page with a screen reader. Our tests use a mail server of their own. Before you invite anybody, send a few updates to mailboxes of yours.
- **Not there yet:** text messages, webhooks, Slack and Microsoft Teams for subscribers, and private pages. Subscribers by text message or webhook come over from Statuspage and get nothing yet. A private page is not imported.
- **Emails that your provider reports as undelivered later** are not read. Look for them at your provider.

If you find a security problem, [report it in private](https://github.com/stainlexhq/stainlex/security).

Everything that is new: [What's new in stainlex 0.6](https://github.com/stainlexhq/stainlex/blob/v0.6.0/docs/cli/whats-new-0.6.md).

## [0.5.1](https://github.com/stainlexhq/stainlex/compare/v0.5.0...v0.5.1) (2026-12-31)

Fixes for the self-hosted status page. If you run one, please upgrade: 0.5.0 left deleted text readable in the database file and its backups.

### Bug Fixes

* **status page, deleted text:** what you delete is now gone from the database file and from new backups. In 0.5.0 it could still be read in both by whoever has the file. The first start of 0.5.1 clears your database, in about 4 seconds for 200 MB. ⚠️ Backups from before stay as they are. The admin deletes its own after 14 days. Delete the copies that you made yourself ([b1b10ae](https://github.com/stainlexhq/stainlex/commit/b1b10aec49e36daf1f33c1473cf9f2329a9d2554))
* **status page, `Idempotency-Key`:** the change log keeps a hash of the key that a script sends, not the key itself. Keys that 0.5.0 stored stay until their line in the log is 400 days old, and are still recognised ([8889bfd](https://github.com/stainlexhq/stainlex/commit/8889bfd528ca8b4aa9604e515fdba99116ee6fca))
* **status page, `/api/v2`:** while a component is under maintenance, `indicator` is `maintenance` and the text is "Service Under Maintenance", as at Statuspage. It said `none` and "System Under Maintenance". ⚠️ A script that compares these words has to know the new ones ([48fdae7](https://github.com/stainlexhq/stainlex/commit/48fdae79e9caea4f66580e1bf1a07c47b5b234f8))
* **status page, restore:** "Last changed" on the page keeps the time of your last real change after `status restore`. It showed the time of the restore ([c6c63fb](https://github.com/stainlexhq/stainlex/commit/c6c63fb27a1a90f88d8c54d045da309e4e1489ef))
* **status doctor:** a real change with `--without-admin` counts as a rehearsal, once the admin has taken it in. The doctor said that nobody had rehearsed ([c15bd9b](https://github.com/stainlexhq/stainlex/commit/c15bd9b8dda4ae0bf3f1db4c1e0e2d799beb3ba5))

The change log still shows your team the text of a deleted incident for 400 days. Somebody whom you switch off stays in the list of people, with their address.

To upgrade, run `docker compose pull` and `docker compose up -d`. Nothing in your `status.yml` has to change, and your SDKs stay as they are.

### Known: `npm audit` reports `js-yaml`

`npm audit` reports [GHSA-2xrw-5p2q-h55j](https://github.com/advisories/GHSA-2xrw-5p2q-h55j) in `js-yaml`. It was published after 0.5.0 was built. The package comes with Jest, and there it reads only a settings file of your own project. The fixed version comes with the next release.

No outside person has reviewed the security of the status page yet. Until then, let only your team reach the admin. [What to do](https://github.com/stainlexhq/stainlex/blob/v0.5.1/docs/cli/guides/status-page-hosting.md#before-you-put-the-admin-on-the-internet). The security review of the MCP server's `execute` tool is still open too. We recommend that you [turn it off](https://github.com/stainlexhq/stainlex/blob/v0.5.1/docs/targets/mcp-server.md#turn-off-the-code-tool) until then.

## [0.5.0](https://github.com/stainlexhq/stainlex/compare/v0.4.4...v0.5.0) (2026-12-30)

Stainlex now writes a status page that you host yourself. The CLI starts faster, `init` shares models and starts new Go SDKs correctly, and the Python and Go SDKs write more API shapes.

### ⚠️ Read this before you put the status page online

AI agents wrote the status page, and automated tests check it. **No outside person has reviewed its security yet.** The review follows this release. Until it is done, let only your team reach the admin, through a VPN or an identity proxy. Your readers never need it. [What to do](https://github.com/stainlexhq/stainlex/blob/v0.5.0/docs/cli/guides/status-page-hosting.md#before-you-put-the-admin-on-the-internet). If you find a security problem, [report it in private](https://github.com/stainlexhq/stainlex/security).

Automated tests check the page against WCAG 2.2 AA. No person has tried it with a screen reader.

It sends no email to subscribers, and it imports nothing from Statuspage. Both come with the next release.

### ✨ New

- 📟 **A status page that you host yourself.** The page is plain files in a bucket at Cloudflare R2, Amazon S3 or Google Cloud Storage, so it stays up when its admin is down. The monitor drafts an incident when a check fails, and you publish it with one click. You can also post from any computer with the store's key, with `--without-admin`. Your team signs in with Google, GitHub, Microsoft, Okta, any OpenID Connect provider, or a link from the server. There is an API in the shapes of the Statuspage API, and backups and restore are commands. Try it on your laptop in five minutes with Docker. [Quickstart](https://github.com/stainlexhq/stainlex/blob/v0.5.0/docs/cli/quickstarts/status-page.md)
  - On 2026-12-30 we held an outage drill with real providers (Google Cloud, Cloudflare R2, GitHub and Gmail). While the server was off, the page answered 340 of 340 requests. A server that was lost was back from its backup in 95 seconds. It was one drill, in a short version.
- 🐍 **Python SDK:** dates in models, responses and body fields, an optional header with a hyphen in its name such as `Idempotency-Key`, and a field of `type: object` with nothing else. Each was refused before ([e0d06fb](https://github.com/stainlexhq/stainlex/commit/e0d06fb23ab0108ba27b5abf3064a15dd37c6e8a)) ([7225622](https://github.com/stainlexhq/stainlex/commit/722562204a4afec56638f2787e8ab9d1e82acac0)) ([fe6f4b6](https://github.com/stainlexhq/stainlex/commit/fe6f4b68907107c8871a011a1f1dfe8add9b44bb))
- 🐹 **Go SDK:** a model that holds itself, an answer that combines a model with fields of its own, `float` and `uuid` formats, optional byte fields, and on version 2 dates, maps of maps, lists of maps and nullable enums ([2d2f4eb](https://github.com/stainlexhq/stainlex/commit/2d2f4eb23a42e43dd897d3aaaee61b005c4b8b2c)) ([ac77280](https://github.com/stainlexhq/stainlex/commit/ac772805b4d93218aae48c8f700b69a03f8702d5))

### ⚡ Faster

- **The CLI starts in 0.4 seconds, not 2.8.** `stainlex --version` now uses 50 MB of memory, not 290 MB. A command loads only the parts it needs ([3cf3b65](https://github.com/stainlexhq/stainlex/commit/3cf3b65f37f1f2e6e78696c29252f6cd948e9171))

### Bug Fixes

* **init, shared models:** `init` moves every model that a shared model uses into `$shared`. The next build refused the config with `Model/SharedUsesUnshared` ([22c3789](https://github.com/stainlexhq/stainlex/commit/22c37899b7ac9ffd973a9e2323ec126d8149ed6e))
* **init, Go version 2:** a new Go SDK starts on version 2, with `enable_v2: true` and a note. An SDK that starts on version 1 can leave it only by breaking its users. A project that `init` or `migrate` imports from Fern or Speakeasy starts there too. An existing config, and an import from Stainless, stay as they are ([0ba6b36](https://github.com/stainlexhq/stainlex/commit/0ba6b36dda0a0f56f6f2ddcdfef67ef64b601331)) ([1b55737](https://github.com/stainlexhq/stainlex/commit/1b55737b29d689d34d14aa3181ed2e8860cc28f3))
* **init, model names:** with a Go target, a schema called `Error`, `File` or `Client` is named `error_model`, `file_model` and so on. It clashed with the Go SDK's own names, so the Go SDK and the CLI did not build ([6c8cff1](https://github.com/stainlexhq/stainlex/commit/6c8cff10aaabfdbf9f7223cd7c0b678736bcbe2d))
* **Go SDK:** a model that holds itself, and an object that holds itself inline, now compile. Two models with clashing names are both written. Before, one was left out ([ff9036f](https://github.com/stainlexhq/stainlex/commit/ff9036f1bbb67bbd47d09e860475ce72d722657d))
* **Python SDK:** a nullable date or date-time in a request keeps `None` inside its annotation, and is sent as its day ([e0d06fb](https://github.com/stainlexhq/stainlex/commit/e0d06fb23ab0108ba27b5abf3064a15dd37c6e8a))
* **upgrade while running:** if stainlex is replaced while `stainlex mcp` or another long-running command is up, the command says "stainlex was replaced while it was running. Restart it." and exits with code 3. Before, it ended with "internal error: Cannot find module" ([b709856](https://github.com/stainlexhq/stainlex/commit/b709856f6482536e9dd0b1f789f235859f4926f5))

### What changes in your SDKs

Nothing changes until you build again. Then the next build may change generated Python and Go code in the places above. Read the diff before you publish. Nothing in your `stainlex.yml` has to change. To start an existing Go SDK on version 2, set `targets.go.options.enable_v2: true`. Code that uses the SDK then has to change.

Everything that is new, with the rest of what to do: [What's new in stainlex 0.5](https://github.com/stainlexhq/stainlex/blob/v0.5.0/docs/cli/whats-new-0.5.md).

The security review of the MCP server's `execute` tool is still open. We recommend that you [turn it off](https://github.com/stainlexhq/stainlex/blob/v0.5.0/docs/targets/mcp-server.md#turn-off-the-code-tool) until then.

## [0.4.4](https://github.com/stainlexhq/stainlex/compare/v0.4.3...v0.4.4) (2026-12-29)


### Bug Fixes

* **cli:** the config that stainlex init --target cli writes now builds at once ([b3493fe](https://github.com/stainlexhq/stainlex/commit/b3493fe1a7666fc12c8dae429d4acecba971be26))
* **core:** a broken $ref that no method uses no longer stops the build at the mock server ([9582fb3](https://github.com/stainlexhq/stainlex/commit/9582fb315a6ccfece8874b293bd17bfbc1cbd18b))

## [0.4.3](https://github.com/stainlexhq/stainlex/compare/v0.4.2...v0.4.3) (2026-12-29)

Installing stainlex no longer reports known vulnerabilities, and the CLI it writes for your API no longer hangs in agents and CI.

### Bug Fixes

* **your CLI, silent input:** a command no longer waits for ever when it is started with an input that nobody writes to, as coding agents and CI runners do. After one second, a command that only reads goes on without it. Any other command says that it is waiting, and how to run it without input ([61b4621](https://github.com/stainlexhq/stainlex/commit/61b46216718a4b6505ee796a7c046d76fded48f3))
* **your CLI, allowed values:** a value that is not in your spec's list prints a warning, and is still sent ([051a526](https://github.com/stainlexhq/stainlex/commit/051a5269f474aa1ce6e276fe2b677b2e9f017a1d))
* **lint:** `stainlex lint` and `stainlex build` warn about a broken `$ref` in a part of your spec that no method uses. ⚠️ A run with `--fail-on warning` can fail on one now ([734a3b7](https://github.com/stainlexhq/stainlex/commit/734a3b74e90962d1e9b5f7ee450669fe26c9b099))
* **diff:** `stainlex diff` no longer calls a new resource breaking in TypeScript and Python ([4aa37ce](https://github.com/stainlexhq/stainlex/commit/4aa37ce9c27aeba6d0d3ff8fa1c99ddfa814fd8f))
* **monitor:** `--dashboard s3://…` writes the dashboard to your bucket. It wrote a local folder ([3a2f30c](https://github.com/stainlexhq/stainlex/commit/3a2f30ca9175524fadd1b804eeb4777482c6bf2c))
* **security:** `ws` and `semver` move to versions without known vulnerabilities. `npm audit` reported 45 findings, all from these two ([7b4b320](https://github.com/stainlexhq/stainlex/commit/7b4b3200de2a933d5a7a1fcdb1b8e6b5800c5436))

To get the two CLI fixes, run `stainlex build` again.

The security review of the MCP server's `execute` tool is still open. We recommend that you [turn it off](https://github.com/stainlexhq/stainlex/blob/v0.4.3/docs/targets/mcp-server.md#turn-off-the-code-tool) until then.

## [0.4.2](https://github.com/stainlexhq/stainlex/compare/v0.4.1...v0.4.2) (2026-12-28)

### Bug Fixes

* **Python SDK:** an API whose token or key is required gets its Python SDK. `stainlex init` sets credentials up this way, and the build then stopped with an error from pyright ([04aaab4](https://github.com/stainlexhq/stainlex/commit/04aaab490758f6f8351dff18412c6050898e2a2c))
* **docs site:** `stainlex init --target docs` turns the docs site on. It left the `docs` key out of `stainlex.yml`, so `stainlex docs` then failed ([f2551ec](https://github.com/stainlexhq/stainlex/commit/f2551ece49a8df2cd3bfc60419c8da95a17338e2))

## [0.4.1](https://github.com/stainlexhq/stainlex/compare/v0.4.0...v0.4.1) (2026-12-28)

Security fixes from GitHub's code scanning. Nothing changes in how you use stainlex.

### Bug Fixes

* **security:** a very long, crafted spec, `go.mod` or config can no longer slow stainlex down through six of its text patterns ([1731856](https://github.com/stainlexhq/stainlex/commit/1731856d7544f643dcec9263e3b974e4da6af504))
* **MCP server:** the code tool escapes a method's name in full before it looks for it in the code. After you upgrade, the next build changes one line of `src/code-tool.ts` in a generated MCP server ([1731856](https://github.com/stainlexhq/stainlex/commit/1731856d7544f643dcec9263e3b974e4da6af504))

The security review of the MCP server's `execute` tool is still open. We recommend that you [turn it off](https://github.com/stainlexhq/stainlex/blob/v0.4.1/docs/targets/mcp-server.md#turn-off-the-code-tool) until then.

## [0.4.0](https://github.com/stainlexhq/stainlex/compare/v0.3.1...v0.4.0) (2026-12-28)

From one OpenAPI spec, stainlex now writes an MCP server, a command-line tool and a docs site, beside your SDKs.

### ⚠️ Coming from 0.3: one command

Only `stainlex.yml` is found by itself now. In the folder of your `stainless.yml`, on a clean git checkout:

```sh
npx @stainlex/cli@0.4.0 init
```

It renames the files and prints how to undo it. Your SDKs stay the same, apart from `config_hash` in `.stats.yml`. Everything
else that changes, CI included: [Upgrade to stainlex 0.4](https://github.com/stainlexhq/stainlex/blob/v0.4.0/docs/cli/upgrade-to-0.4.md).

### ✨ New

- 🤖 **An MCP server for your API,** so an AI assistant can look it up and call it. It runs with Node, as a Cloudflare Worker,
  or from a Docker image. Set `mcp_server: true`, then `stainlex build`. [Guide](https://github.com/stainlexhq/stainlex/blob/v0.4.0/docs/targets/mcp-server.md)
  - ⚠️ **Its `execute` tool, which runs code that the assistant writes, has not had its security review yet. We recommend that you turn it
    off for now:** set `enable_code_tool: false`, or start the server with `--no-tools=code`.
    [How](https://github.com/stainlexhq/stainlex/blob/v0.4.0/docs/targets/mcp-server.md#turn-off-the-code-tool)
- ⌨️ **A CLI for your API:** `stainlex init --org Bookshop --target go --target cli`. [Guide](https://github.com/stainlexhq/stainlex/blob/v0.4.0/docs/targets/cli.md)
- 📚 **A docs site** with your SDKs and HTTP on every page, which you own: `stainlex docs`. [Guide](https://github.com/stainlexhq/stainlex/blob/v0.4.0/docs/guides/docs-site/index.md)
- 🧩 **Code samples in your spec,** for Mintlify, ReadMe, Redocly, Bump.sh and GitBook: set `openapi.code_samples`.
- 🛠️ **stainlex as tools for a coding agent:** `stainlex mcp`. Read-only and offline unless you allow more. [Reference](https://github.com/stainlexhq/stainlex/blob/v0.4.0/docs/cli/commands/mcp.md)
- 📦 **Imports from Stainless, Fern, Speakeasy and Mintlify:** `stainlex migrate` shows what would change, `stainlex init` does it.
- 🔎 **`stainlex explain`** explains a diagnostic code or a config key.

### 🚧 Known limits

- SDKs are written in TypeScript, Python and Go only.
- The MCP server needs the TypeScript SDK, and the CLI needs the Go SDK.
- The MCP Worker was tried, deployed, with Claude Code and not yet with other assistants. It does not speak the older SSE transport.
- The CLI's release steps were tested on local repositories, not on GitHub.
- The docs site does not show the commands of the CLI yet.
- A build replaces its output folder, `node_modules` in it too. Lock files stay.

More examples and all limits: [What's new in stainlex 0.4](https://github.com/stainlexhq/stainlex/blob/v0.4.0/docs/cli/whats-new-0.4.md).

### Bug Fixes

* **build:** `--integrate` works when the Windows temp folder has a short name such as `RUNNER~1` ([4f7d58b](https://github.com/stainlexhq/stainlex/commit/4f7d58bc941c16dfe045a689639de25a67842f48))
* **adopt:** finds a file when its folder is a link or a Windows short name ([662a789](https://github.com/stainlexhq/stainlex/commit/662a789aa38d741ee15131e297d318a62bb2fcca))

## [0.3.1](https://github.com/stainlexhq/stainlex/compare/v0.3.0...v0.3.1) (2026-12-26)


### Bug Fixes

* **npm publishing:** the first publish of a new TypeScript SDK is public. npm publishes a new package with a scope privately unless told otherwise. A package that npm already has keeps its access, and so does a level that you set yourself ([1c2c95e](https://github.com/stainlexhq/stainlex/commit/1c2c95eeaa2c9b328e7c86493ed5d40d895092e1), [4f5e209](https://github.com/stainlexhq/stainlex/commit/4f5e2090c0901217bff1553b67da3b8f2ead0da6))
* **npm publishing:** `bin/publish-npm` fills in a missing `repository` when it publishes, because npm checks it for trusted publishing ([1c2c95e](https://github.com/stainlexhq/stainlex/commit/1c2c95eeaa2c9b328e7c86493ed5d40d895092e1))
* **npm publishing:** the generated npm workflows use Node 24. The Node versions that your SDK supports do not change ([256db41](https://github.com/stainlexhq/stainlex/commit/256db4135727465dd397e4c908b9d21ce73eed83))

After you upgrade, the next build changes `bin/publish-npm` and three workflow files of a TypeScript SDK.

## [0.3.0](https://github.com/stainlexhq/stainlex/compare/v0.2.0...v0.3.0) (2026-12-24)


### Features

* **artefacts:** readme_title for Python and Go (F34) ([1a42f7c](https://github.com/stainlexhq/stainlex/commit/1a42f7cdbbf800061df104331f0fb055ec0908ce))
* **build:** skip unsupported members with a warning, and a generated support matrix ([2de25d9](https://github.com/stainlexhq/stainlex/commit/2de25d9d169563d47fd5b0f102524583a0690bf1))
* **build:** skip unsupported members with a warning, and a generated support matrix ([25fa388](https://github.com/stainlexhq/stainlex/commit/25fa388b29a6b93f085b5a6d3aec4c8954725cc5))
* **build:** skip unwritable members with a warning (F20) ([19e704f](https://github.com/stainlexhq/stainlex/commit/19e704f9f625071db5cb6ecc5eb84e3f592f74ae))
* **cli:** group repeated notes ([1e9ed8d](https://github.com/stainlexhq/stainlex/commit/1e9ed8d61a0b5f31c4797ff31a6fc335f14f126d))
* **cli:** group repeated notes in every report (F4) ([8b4f55d](https://github.com/stainlexhq/stainlex/commit/8b4f55df82b05d483af79b8fc1ecb28b2b6c37fe))
* **config:** expand and append patch operations, and a model's config key (F4) ([b18ed6c](https://github.com/stainlexhq/stainlex/commit/b18ed6cab0919651f10867d9f68855734b4d01a8))
* **config:** openapi.code_samples reports a Note; it changes the published spec, not the SDK (F36, F2) ([0be6881](https://github.com/stainlexhq/stainlex/commit/0be6881fa93297b41fa357c9f94e7f8b032e477b))
* **conformance:** Python and Go conformance from the package (F20) ([515ffb7](https://github.com/stainlexhq/stainlex/commit/515ffb7996f9978106da4ffcc2a48b2647a86edc))
* **core:** diff --breaking checks its test dependencies first (F41) ([9ccf508](https://github.com/stainlexhq/stainlex/commit/9ccf5081cbacac510d13baa569bfdaec3ff1b340))
* **diagnostics:** messages for users, detail behind --debug (F4) ([f6b1ff5](https://github.com/stainlexhq/stainlex/commit/f6b1ff5906a997e0d03d407a442998b08cf3789d))
* **diagnostics:** the monitor gap diagnostics (F48) ([e1f64ca](https://github.com/stainlexhq/stainlex/commit/e1f64cad9c53ae479ebca90e1786c70fd592dff9))
* **diff:** --offline for the baseline check environment (F41) ([a288693](https://github.com/stainlexhq/stainlex/commit/a288693ec4631e9dab4e71edc237c80e9a1d1252))
* **go:** array request bodies (F23) ([48d65b4](https://github.com/stainlexhq/stainlex/commit/48d65b46721a869d8eea16222399fab662d1f418))
* **go:** bodies sent whole without a body_param_name (F23) ([cd6e400](https://github.com/stainlexhq/stainlex/commit/cd6e4008c75564f94a093fcf65452f6421d5ab85))
* **go:** body cursors through a body-preserving request clone (F23, F13) ([248daea](https://github.com/stainlexhq/stainlex/commit/248daea5f1d553ec05527541c9c9236047b07a57))
* **go:** build, vet and test the output in build (F23, F35) ([2c3da1b](https://github.com/stainlexhq/stainlex/commit/2c3da1bbfa4db7867572bf49f30c4495133ef4a1))
* **go:** close the v2-only refusals on Petstore and Spotify (F23) ([ccc26c8](https://github.com/stainlexhq/stainlex/commit/ccc26c884f3accab87bb797b741cd6022dfe388b))
* **go:** continue_on_empty_items on both surfaces (F23, F13) ([ded2238](https://github.com/stainlexhq/stainlex/commit/ded22389288eb50f7ef702166500e725a4c93870))
* **go:** cursor pagination in every form on both surfaces (F23, F13) ([169e64d](https://github.com/stainlexhq/stainlex/commit/169e64d7c2b90c1037d51b28961e4c604d6e7dfc))
* **go:** cursor_id pagination on v2, and forward paging of backward schemes (F23, F13) ([c37aab5](https://github.com/stainlexhq/stainlex/commit/c37aab555d124423c0d2a4dcd86f5bf230675a97))
* **go:** cursor_url pagination on both surfaces (F23, F13) ([a0485f9](https://github.com/stainlexhq/stainlex/commit/a0485f95301d8cf07651dd62890b7ca91bd1cefd))
* **go:** deprecation comments and README examples (F23, F34) ([183da50](https://github.com/stainlexhq/stainlex/commit/183da501b1ed0d8927b55aee701033a906b72bc9))
* **go:** fake_page pagination on both surfaces (F23, F13) ([bffffaf](https://github.com/stainlexhq/stainlex/commit/bffffaf88069aa89fecc7fc471d798fecbf8cff0))
* **go:** header parameters on both surfaces (F23) ([ad9eb78](https://github.com/stainlexhq/stainlex/commit/ad9eb7895ad90f56d805f70db086f03f83345991))
* **go:** integer path parameters (F23) ([553d3d3](https://github.com/stainlexhq/stainlex/commit/553d3d35745ed35973199a339f21f3265fd20bd0))
* **go:** link the contributing guide from the README (F23, F34) ([9ae7ff9](https://github.com/stainlexhq/stainlex/commit/9ae7ff93a06af2b8c705d0719892d32500f3189f))
* **go:** Link-header next pages replace the query (F13, F23) ([fcafdd2](https://github.com/stainlexhq/stainlex/commit/fcafdd2e6adf8d27a54c9bc54dca00de67739c65))
* **go:** lists of inline objects in responses (F23) ([341b169](https://github.com/stainlexhq/stainlex/commit/341b169c4c67a65a073cae54f952887338fff20d))
* **go:** map responses (F23) ([d82f695](https://github.com/stainlexhq/stainlex/commit/d82f695801173f9ef2239a8f95e60047a994da3c))
* **go:** nested pagination fields on both surfaces (F23, F13) ([47873c4](https://github.com/stainlexhq/stainlex/commit/47873c4dabe069d9ebe41b4b1d715c3d67830624))
* **go:** nullable inline objects and maps in responses (F23) ([4d2233a](https://github.com/stainlexhq/stainlex/commit/4d2233a6052ad561b80747d61b23fc05e5a2e1af))
* **go:** nullable maps and lists in v2 params (F23) ([5b6cda1](https://github.com/stainlexhq/stainlex/commit/5b6cda131414f1dbf59f3f8f317dcd7b847b42d0))
* **go:** offset pagination (F23, F13) ([1da1330](https://github.com/stainlexhq/stainlex/commit/1da13301ae6b04bbcad72f76d77160f4cb31a41b))
* **go:** offset pagination without a total on both surfaces (F23, F13) ([b9a0e55](https://github.com/stainlexhq/stainlex/commit/b9a0e55378f97e4c1f34d28d6b5922d4ff2516e6))
* **go:** page items from an allOf object (F23, F13) ([58c3f61](https://github.com/stainlexhq/stainlex/commit/58c3f6105f447858af69f4151e1b43d84a6a1dee))
* **go:** page_number pagination on both surfaces (F23, F13) ([2ce266c](https://github.com/stainlexhq/stainlex/commit/2ce266c5eff377a2125ef6433a2e7419e95e2454))
* **go:** pagination fields with no purpose on both surfaces (F23, F13) ([ea5d59d](https://github.com/stainlexhq/stainlex/commit/ea5d59dd944f643d9d8eca17751f4ebe8e39b22a))
* **go:** pagination on POST methods on both surfaces (F23, F13) ([ebb24ac](https://github.com/stainlexhq/stainlex/commit/ebb24ac8982cfa73fb49e2a96f7709fd561c8025))
* **go:** query parameters beside a request body on both surfaces (F23) ([35ceb50](https://github.com/stainlexhq/stainlex/commit/35ceb507b0af4706b0f13e6d33e8400fb4dfc432))
* **go:** raw bodies with query parameters on v1 (F23, F15) ([90300ba](https://github.com/stainlexhq/stainlex/commit/90300ba56c77750826f9f410757e4ee72d05f9eb))
* **go:** the repository files (F23, F34) ([2676b8f](https://github.com/stainlexhq/stainlex/commit/2676b8f506a3d7c4664e889d39c54e2255644459))
* **go:** top-level-array and header pagination fields on both surfaces (F23, F13) ([072acad](https://github.com/stainlexhq/stainlex/commit/072acad74fe24952f88d5337f34c87e7481d0059))
* **go:** unknown values as any on both surfaces (F23) ([2ed4bb9](https://github.com/stainlexhq/stainlex/commit/2ed4bb9b4d8a14f8163cca1e1833c480425b16fc))
* **go:** v1 shared models used in requests (F23) ([cd45984](https://github.com/stainlexhq/stainlex/commit/cd45984038d74b4d3da9cb7d984651eba89406c3))
* **go:** v2 path fields beside query fields, multipart bodies and alone on GET (F23) ([ab1b04f](https://github.com/stainlexhq/stainlex/commit/ab1b04f071bd631a4b2a17c3bba768fb14671576))
* **init:** choose the targets (F9) ([02bda03](https://github.com/stainlexhq/stainlex/commit/02bda03c66861545f34cba5da50a8a6e85db60fe))
* **lint:** say what --fix changed (F4) ([5751bda](https://github.com/stainlexhq/stainlex/commit/5751bdaa8816c5eb0da61ed1f488823b28d92fe4))
* **monitor:** --history on every runner (F48) ([448df93](https://github.com/stainlexhq/stainlex/commit/448df935d12317ab14de181ebd7c1ef4381d9f8a))
* **monitor-runners:** an S3-compatible endpoint for a shared history store (F48) ([bbab0da](https://github.com/stainlexhq/stainlex/commit/bbab0da1cde6c4d25f3da8bbc3a34507ceb31757))
* **monitor-runners:** Cloud Storage and D1 run history stores (F48) ([0845212](https://github.com/stainlexhq/stainlex/commit/084521241ccac532b20aa73bd25a1cb08c6fac27))
* **monitor-runners:** S3 and R2 run history stores (F48) ([3964a25](https://github.com/stainlexhq/stainlex/commit/3964a25357f84cffce28bf643c652083a490e82c))
* **monitor:** a heartbeat to a URL the user configures (F48) ([b1d2244](https://github.com/stainlexhq/stainlex/commit/b1d22449c93ac17793dae6e3fb0ef61e42f42fa4))
* **monitor:** a PagerDuty Events v2 alert channel (F48) ([40d635c](https://github.com/stainlexhq/stainlex/commit/40d635c73b5ce8765c8cbd5ca9c7c1f31b19a835))
* **monitor:** a signed webhook alert channel (F48) ([e939126](https://github.com/stainlexhq/stainlex/commit/e939126b6979f637c6f6171240729f0bfdcd2e42))
* **monitor:** a static dashboard from run history (F48) ([12ed2e4](https://github.com/stainlexhq/stainlex/commit/12ed2e4fa253d14bc58e54d9fe4c744e64ff20ab))
* **monitor:** alert channels in bundles and deploy files (F48) ([b496393](https://github.com/stainlexhq/stainlex/commit/b496393cdbc773bf4b3f46d7a464c8fa22d73f40))
* **monitor:** alert quorum across locations without a coordinator (F48) ([ce33a58](https://github.com/stainlexhq/stainlex/commit/ce33a58119a8654e01df10712e26359d62a6c68e))
* **monitor:** an alert-channel port with Slack as its first channel (F48) ([07becd6](https://github.com/stainlexhq/stainlex/commit/07becd61eb182b8d8acbd96c4f680a98466a0404))
* **monitor:** an email alert channel over SMTP (F48) ([66f50a9](https://github.com/stainlexhq/stainlex/commit/66f50a9ef13611f870c0e9546d97815a9634f237))
* **monitor:** an SMTP mail transport for the email channel (F48) ([a4f27e9](https://github.com/stainlexhq/stainlex/commit/a4f27e95be5579efc38ce6ab748d74551bebdb06))
* **monitor:** condition steps (F48) ([a1b453b](https://github.com/stainlexhq/stainlex/commit/a1b453be50005e6027f52337bc731dabd726f6c1))
* **monitor:** every run records its history when asked (F48) ([6b9d936](https://github.com/stainlexhq/stainlex/commit/6b9d936338d3b35753497e51c71d7e5e9c868f57))
* **monitor:** import Runscope condition steps (F48) ([b60187f](https://github.com/stainlexhq/stainlex/commit/b60187f2fe12da012ac7fb1e4fa715a825335676))
* **monitor:** import Runscope notifications as alert channels (F48) ([60528b7](https://github.com/stainlexhq/stainlex/commit/60528b7a1531a260032e7a98db246db5a5f6defc))
* **monitor:** mark every unconverted Runscope item in the check file (F48) ([d0b457e](https://github.com/stainlexhq/stainlex/commit/d0b457e094e3aee3bfd1aad6daef35233cf978a3))
* **monitor:** PagerDuty incident decisions and Events v2 payloads (F48) ([de1dec7](https://github.com/stainlexhq/stainlex/commit/de1dec75ce313e4e26a2ef20b1bb13bf166c09b9))
* **monitor:** rebuild the dashboard after each run (F48) ([6a77065](https://github.com/stainlexhq/stainlex/commit/6a7706580b267c98ec1db21d332c7700d39af429))
* **monitor:** record and surface every failed delivery (F48) ([44c01ab](https://github.com/stainlexhq/stainlex/commit/44c01ab5641e8f314504d0c96f9048d6ad5d6b14))
* **monitor:** route gs:// and D1 run history (F48) ([a2a412a](https://github.com/stainlexhq/stainlex/commit/a2a412a267f9a20614d296dbb23b3dd63bde18f5))
* **monitor:** run history retention (F48) ([d846f34](https://github.com/stainlexhq/stainlex/commit/d846f3444d872342fbaaf65fecd76618ae956722))
* **monitor:** run history, a dashboard, alert channels, heartbeats and locations for stainlex monitor ([2de25d9](https://github.com/stainlexhq/stainlex/commit/2de25d9d169563d47fd5b0f102524583a0690bf1))
* **monitor:** run history, a dashboard, alert channels, heartbeats and locations for stainlex monitor ([25fa388](https://github.com/stainlexhq/stainlex/commit/25fa388b29a6b93f085b5a6d3aec4c8954725cc5))
* **monitor:** run history, its port and the file store (F48) ([c253216](https://github.com/stainlexhq/stainlex/commit/c253216a91eba0826593a96dd317e7acf8bbdd80))
* **monitor:** run id and location in the run report (F48) ([e6c095f](https://github.com/stainlexhq/stainlex/commit/e6c095fd0e1c5c8757eb666c2a838d34bb08f4e8))
* **monitor:** run id and location in the themed report (F48) ([265ae1d](https://github.com/stainlexhq/stainlex/commit/265ae1d97e2a15cd91a264bedbbdb163b092077b))
* **monitor:** Standard Webhooks v1 signatures (F48) ([ba555df](https://github.com/stainlexhq/stainlex/commit/ba555df17931e330c3b97b77df4ab61e96be4347))
* **monitor:** the config.yml settings file (F48) ([d0d2abf](https://github.com/stainlexhq/stainlex/commit/d0d2abf4e0142504f3b688c95abeb44c3c8b3dcc))
* **monitor:** the dashboard check page shows description, schedule and alerts (F48) ([9e39195](https://github.com/stainlexhq/stainlex/commit/9e3919533c43e5da6b9eba581c99ea92e18e8959))
* **monitor:** the HTML run report in the stainlex theme (F48) ([1ed55a6](https://github.com/stainlexhq/stainlex/commit/1ed55a6a5aeca9b1e858477e6ee79392e1bc9333))
* **python:** a positional array body sent whole (F22, F19) ([b7d2c82](https://github.com/stainlexhq/stainlex/commit/b7d2c82c999335fd3ce11ebedef206562eca5c43))
* **python:** alias and format on one field (F22) ([1b44745](https://github.com/stainlexhq/stainlex/commit/1b4474507792033cfde95b872c65d9a95ea0780a))
* **python:** cursor_url pagination (F22, F13) ([68eacc6](https://github.com/stainlexhq/stainlex/commit/68eacc6711f1f1c29d6a48414bcbceeb10cbfe3c))
* **python:** find a shared model and params twin clash at inspect (F22) ([4f9a6e1](https://github.com/stainlexhq/stainlex/commit/4f9a6e1de5e2142350015afc3af8b5c2bb103987))
* **python:** header parameters (F22) ([1405b31](https://github.com/stainlexhq/stainlex/commit/1405b31c20f950a57cfb49f81098bd8e739b08d2))
* **python:** integer path parameters (F22) ([e6c0648](https://github.com/stainlexhq/stainlex/commit/e6c0648744d75fdd5a748b64fd78591f218079c0))
* **python:** nested pagination fields (F22, F13) ([eb0a551](https://github.com/stainlexhq/stainlex/commit/eb0a551ee81b6407706acc035a3d3bfd392d7db2))
* **python:** offset pagination (F22, F13) ([041c9b3](https://github.com/stainlexhq/stainlex/commit/041c9b34d25dfa4e1f137065a2cdb578201c45b4))
* **python:** offset pagination without a total (F22, F13) ([96fd16f](https://github.com/stainlexhq/stainlex/commit/96fd16f09aaa7cde7acd8cf6a77175105d6a18cc))
* **python:** page fields without a pagination purpose (F22, F13) ([a75a433](https://github.com/stainlexhq/stainlex/commit/a75a43303d85bcf15f3d56248cd766e00103a6dc))
* **python:** page_number pagination without page fields (F22, F13) ([8eee767](https://github.com/stainlexhq/stainlex/commit/8eee767180cb1eb441156074cd6328435a3e9db0))
* **python:** params twins of shared models (F22) ([5328b2e](https://github.com/stainlexhq/stainlex/commit/5328b2eacc66b76d40ce615755d9d7be2da10c74))
* **python:** raw binary request bodies (F22, F19) ([9eb143d](https://github.com/stainlexhq/stainlex/commit/9eb143dea62505da29df79640c517b8b01c50e4b))
* **python:** rename a path parameter that clashes with a body field (F22) ([37ce2f5](https://github.com/stainlexhq/stainlex/commit/37ce2f595abaf373a7919641dc7c538b2913c04a))
* **python:** repository files and the README Contributing section (F22, F34) ([91fde27](https://github.com/stainlexhq/stainlex/commit/91fde279959165339a0d3a49206bc00cf495cb85))
* **python:** repository links from production_repo (F22, F37) ([c9e29a0](https://github.com/stainlexhq/stainlex/commit/c9e29a0d6b1e47b33c80981c68271eb1e4710986))
* **python:** request bodies sent whole (F22, F19) ([ce55bd3](https://github.com/stainlexhq/stainlex/commit/ce55bd3609050265b7cb162320a3cd692676018c))
* **python:** sort model fields as Stainless does (F22) ([9c2f047](https://github.com/stainlexhq/stainlex/commit/9c2f0475d09bdac62532977672eec680d981b72a))
* **python:** sort_schema_properties: false keeps params classes in spec order (F22) ([eaff49a](https://github.com/stainlexhq/stainlex/commit/eaff49a6aead8918a97437f3599a9214c582c0a4))
* **python:** the remaining pagination options (F22, F13) ([c0d8fba](https://github.com/stainlexhq/stainlex/commit/c0d8fbacf6cc5729da18b941864d350b6861915c))
* **python:** top-level-array and header pagination fields (F22, F13) ([7550e8f](https://github.com/stainlexhq/stainlex/commit/7550e8fc94a693b17a9680a6147046a0e3180b05))
* **python:** type-check and test the output in build (F22, F35) ([01c7860](https://github.com/stainlexhq/stainlex/commit/01c78602c4908c8233ae1cf2d2eeed540de87225))
* **python:** write requirements-dev.lock (F22) ([d256d64](https://github.com/stainlexhq/stainlex/commit/d256d64712f1e6753bf7ec9928b7dca11b387ba7))
* **sdk-model:** name an object inside a map (F7) ([265b236](https://github.com/stainlexhq/stainlex/commit/265b23690bbbcc99a2775f21fac0632e3845a73f))
* **sdk-model:** offer query_settings.array_format: repeat as the fix for explode on an array (F19, U-17) ([74aa262](https://github.com/stainlexhq/stainlex/commit/74aa262c8b05d7bc4e7ce14582e02c9f6b626670))
* **sdk-model:** one field order for every target (F7, F22, F23) ([166a865](https://github.com/stainlexhq/stainlex/commit/166a8653cf39fb2a696cc757e115a48ea18922d1))
* **sdk-model:** read a nullable model request body as the model (F19, F22) ([31c8839](https://github.com/stainlexhq/stainlex/commit/31c8839f6ffe7f967c53f77fda60169ca5103fec))
* **sdk-model:** shared models may use only shared models (F7) ([4bc8610](https://github.com/stainlexhq/stainlex/commit/4bc8610b894444b19c2a6f62aa2046f24d5dca09))
* **surface:** judge breaking changes by position in every target (F41) ([bb476dd](https://github.com/stainlexhq/stainlex/commit/bb476ddbba2ebb5e749788c1c8a6c87806e6c5db))
* **targets:** organization.github_org for Python and Go (F37) ([be9cfaf](https://github.com/stainlexhq/stainlex/commit/be9cfaf8b7c9c21584e2f797a6fd5a7eb9232bef))
* **targets:** Python and Go write the shapes Stainless SDKs use, with complete pagination ([2de25d9](https://github.com/stainlexhq/stainlex/commit/2de25d9d169563d47fd5b0f102524583a0690bf1))
* **targets:** Python and Go write the shapes Stainless SDKs use, with complete pagination ([25fa388](https://github.com/stainlexhq/stainlex/commit/25fa388b29a6b93f085b5a6d3aec4c8954725cc5))


### Bug Fixes

* **artefacts:** README examples of a skipped method (F34) ([448b48d](https://github.com/stainlexhq/stainlex/commit/448b48d981df782351883bf2773693e6cb10cb73))
* **bootstrap:** share the model naming service (F9) ([82f823d](https://github.com/stainlexhq/stainlex/commit/82f823d74ba7165d133d2a5d04e281b3b01e954b))
* **build:** a used model offers only --skip-unsupported, a block reports every pass, the tree check sees the skips (F20) ([180e769](https://github.com/stainlexhq/stainlex/commit/180e769bed70862786aa6586398b4d2c5a51ad05))
* **cli:** a blocked target always exits 1 ([8e45299](https://github.com/stainlexhq/stainlex/commit/8e45299c20ff0206bc038755c240d44c08a2190f))
* **cli:** the full report expectations carry skipped and applied (F4) ([958f71c](https://github.com/stainlexhq/stainlex/commit/958f71ce19f57d19ffe7ff225bf4b55ed1ef76ac))
* **config:** --target narrows which targets a key's verdict counts (F2) ([0533ad4](https://github.com/stainlexhq/stainlex/commit/0533ad4060e2d9191c34b60abbf7e6cbca7d4ec6))
* **config:** a key under targets.&lt;t&gt; belongs to &lt;t&gt; at any depth (F2) ([ebfaf82](https://github.com/stainlexhq/stainlex/commit/ebfaf82def8021546cd6f59ce8e650ef269cfb4c))
* **config:** a production_repo that names no repository names no release branch (F38, R44) ([c3d85c2](https://github.com/stainlexhq/stainlex/commit/c3d85c2c49167b7f9f84856604db807cac410cf1))
* **config:** move the whole yaml pair with its comment, refuse a move with no destination ([8137d4a](https://github.com/stainlexhq/stainlex/commit/8137d4a28711f57d2899caf247c5468fe7c8ded7))
* **config:** one resolved production repository for every reader (F37) ([cf431d1](https://github.com/stainlexhq/stainlex/commit/cf431d1a71eb824fe52865c21793a9e74e6a05c3))
* **config:** report a misplaced enable_v2 ([99f0e14](https://github.com/stainlexhq/stainlex/commit/99f0e14e3a53d699097d693d57f89000afca1ba0))
* **config:** review findings for 1377 and R41, one repository rule and extension verdicts (F37, F2) ([6856824](https://github.com/stainlexhq/stainlex/commit/6856824ca54b8b6c3ad6d1652ade665882638529))
* **config:** skip patches edit only what they add (F4) ([48ac566](https://github.com/stainlexhq/stainlex/commit/48ac5669c29eb9d917741d58b8b89ad8686d6977))
* **config:** the repository rule accepts only GitHub's owner/name characters (F37) ([54ef93f](https://github.com/stainlexhq/stainlex/commit/54ef93fa8ffb0e1e6830b32f3271cc2252a95ce9))
* **conformance:** add -mod=mod to the user's GOFLAGS instead of replacing them (F20) ([ec7629c](https://github.com/stainlexhq/stainlex/commit/ec7629c9f03468a46f9f9bf75fab842d3a910e8f))
* **conformance:** never pick a free-threaded or debug Python (F20) ([d6bebbc](https://github.com/stainlexhq/stainlex/commit/d6bebbcd42e873d06c3cdfb72a98ebd4e1727dec))
* **conformance:** only a missing Go module makes a failed probe a cold cache (F20) ([5fb2ec2](https://github.com/stainlexhq/stainlex/commit/5fb2ec2264557a7ccc25afd55cc437df098b1dca))
* **conformance:** stable Python and locked packages outside a checkout (F20) ([877e223](https://github.com/stainlexhq/stainlex/commit/877e2238797b916b30c15f92c9a4009b4e401715))
* **conformance:** unreadable uv python list output is an environment failure (F20) ([6611109](https://github.com/stainlexhq/stainlex/commit/6611109e07755943b835ae69b6e6cb4858d92de1))
* **core:** diff --breaking type-checks with the pinned pyright (F41) ([cd973c8](https://github.com/stainlexhq/stainlex/commit/cd973c89b094237a144fd59173d8d34693b269cc))
* **core:** diff gives the full uv-not-found reason when its warning is silenced (F41) ([8912268](https://github.com/stainlexhq/stainlex/commit/8912268012ab270bc56e654e08ab19126b939e57))
* **core:** diff releases the check environment on every baseline path (F41) ([c2d701a](https://github.com/stainlexhq/stainlex/commit/c2d701a3662cd387c2d2ac05041e6df151b44f99))
* **core:** diff reports only its own error when the check environment is missing (F41) ([cce93ae](https://github.com/stainlexhq/stainlex/commit/cce93ae776915e26e1f32f0e320ca28331e4013e))
* **core:** integrate falls back when pyright cannot be installed (F37) ([a18a5bd](https://github.com/stainlexhq/stainlex/commit/a18a5bd070fde77e245b52ff3d79747b82c4f072))
* **core:** integrated-tree check uses the pinned pyright from the user cache (F37) ([aad295a](https://github.com/stainlexhq/stainlex/commit/aad295ad7e95cea3be860b7ad731db7f1718df1e))
* **core:** rebuild a cached venv whose base Python is gone (F20) ([cd35a75](https://github.com/stainlexhq/stainlex/commit/cd35a754a93f3e16ef3893193a1366682511730e))
* **diagnostics:** pass --debug to the reporter instead of holding it, F4 detail note, migrate tsconfig reference ([e764bbe](https://github.com/stainlexhq/stainlex/commit/e764bbe0bf84a826cf5f0a00c7ad04e5d7073569))
* **go:** a Link rel matches next as a whole token (F23, F21) ([f076815](https://github.com/stainlexhq/stainlex/commit/f07681544a94235582c64d414cd857bccd065adb))
* **go:** admissible pins for the unknown and nullable value forms (F23) ([37d09ba](https://github.com/stainlexhq/stainlex/commit/37d09ba501a30ec2db1b9c6fd4b42438dda7c80e))
* **go:** Clone returns nil for a one-shot body instead of panicking (F23) ([3022739](https://github.com/stainlexhq/stainlex/commit/3022739adcce96850c358d828868da8f9f0ab5e5))
* **go:** credentials refusal names the unbound schemes and the option to bind (F23, U-12) ([a7b905a](https://github.com/stainlexhq/stainlex/commit/a7b905ab6160388b6f9e81b948b67a6635bbf239))
* **go:** escape the logged newline in the example test (F23) ([52800fc](https://github.com/stainlexhq/stainlex/commit/52800fc94846c786e9f79bf50a3db6272b00ab3d))
* **go:** feed Prism the built mock spec, run Petstore go test, return the check outcome ([e4a7897](https://github.com/stainlexhq/stainlex/commit/e4a789715c461e0f1827c28e13bcb86a09966fd7))
* **go:** generated test calls set header fields after the body fields, as the params struct declares them (F23) ([f085723](https://github.com/stainlexhq/stainlex/commit/f085723884d108850548f3a3953f390db4cce858))
* **go:** Link-header next pages merge the query as pinned (F13, F23) ([580302d](https://github.com/stainlexhq/stainlex/commit/580302d3a8d91326af4011038c79d4b7bf61477a))
* **go:** pagination review fixes (F13, F23) ([8e520d3](https://github.com/stainlexhq/stainlex/commit/8e520d34bc5081ee651007a9c8323fd86de31ef1))
* **go:** pagination tail review findings (F23, F13) ([551c650](https://github.com/stainlexhq/stainlex/commit/551c650f4659536c3c9927597c00453befc59887))
* **go:** pagination tail review r1 findings, and TypeScript's Link parse (F23, F21, F13) ([e4d88b3](https://github.com/stainlexhq/stainlex/commit/e4d88b34d44199469e6ed793000f617250e3c030))
* **go:** review minors for 1431 and 1434 (F23, F13) ([09c2a20](https://github.com/stainlexhq/stainlex/commit/09c2a207a871a62277bf2f4b3f4e5e0775a61ac3))
* **go:** spread a nullable declared-model body on v1 and v2 (F23, F19) ([d4c24fd](https://github.com/stainlexhq/stainlex/commit/d4c24fd6dd955ec0d803710c12601bc5530ca8e1))
* **go:** tasks 1420-1425 review findings, admissible openai-go pin (F23) ([29d9b77](https://github.com/stainlexhq/stainlex/commit/29d9b773401786052426f4c8d4604a3248234228))
* **go:** tasks 1421-1423 review findings (F23) ([c096de6](https://github.com/stainlexhq/stainlex/commit/c096de6f536af6789fe53ce945ad400eb423281d))
* **go:** v1 headers follow v2's refusals (F23) ([799802c](https://github.com/stainlexhq/stainlex/commit/799802c23ebad4a61b31dabe3eb8428c74899f4d))
* **init:** flag a relative server URL (F9) ([9dba045](https://github.com/stainlexhq/stainlex/commit/9dba045c6dce648b8e4afd4e1b903622755aea93))
* **init:** no self-made name collisions (F9) ([e892bd9](https://github.com/stainlexhq/stainlex/commit/e892bd9aa29f1c0f4a9b882f757ffe2d98e3a00f))
* **migrate:** parity type-checks with the pinned pyright (F46) ([b45f165](https://github.com/stainlexhq/stainlex/commit/b45f1652883c81bcaaa0b25b1cf731b4c28f83a8))
* **monitor:** --no-excerpts on the rebuilt dashboard; a dashboard needs a history (F48) ([9eef41c](https://github.com/stainlexhq/stainlex/commit/9eef41c73708063e65978f05acb28d0eab3c1eda))
* **monitor-runners:** D1 history in versioned chunks, GCS on the shared base (F48) ([4f237dd](https://github.com/stainlexhq/stainlex/commit/4f237dd94611fc9af18c8e9c7a27476f1e6f1615))
* **monitor-runners:** history store reads never reject (F48) ([012cdbf](https://github.com/stainlexhq/stainlex/commit/012cdbf18cf7ea7b0122eef7f34a3914d88ef049))
* **monitor-runners:** refuse a half-set S3 key pair (F48) ([1dace5d](https://github.com/stainlexhq/stainlex/commit/1dace5d2365772971efa55b7f7a335d19a8fcc2b))
* **monitor:** a D1 prune never deletes a newer uncommitted summary (F48) ([a23c038](https://github.com/stainlexhq/stainlex/commit/a23c0388f4aef7d2c61f85b12e7200ff67e8c560))
* **monitor:** a history store that cannot be built never fails the run (F48) ([b002477](https://github.com/stainlexhq/stainlex/commit/b002477087acab144e54f582da6229e92866b776))
* **monitor:** a numeric Runscope condition is graded with changes (F48) ([74ae626](https://github.com/stainlexhq/stainlex/commit/74ae62627d0e053fa36780a8bd585acbbb0a65ac))
* **monitor:** a PagerDuty 400 is final, not retried forever (F48) ([14150ae](https://github.com/stainlexhq/stainlex/commit/14150aedf04aab303e21a2ff08dcf497bb571227))
* **monitor:** a skipped use step never fails on its variables (F48) ([0b764bb](https://github.com/stainlexhq/stainlex/commit/0b764bb030e77a25c5a7fff5159f9f50008948b7))
* **monitor:** a webhook per check change, not per failing run (F48) ([512b654](https://github.com/stainlexhq/stainlex/commit/512b65448c95b90dbb8f7b20de766564c1a16ac1))
* **monitor:** an outage costs one retry budget per channel, incidents survive a bad config (F48) ([32a5862](https://github.com/stainlexhq/stainlex/commit/32a5862088df79b0afea2f85fe6825fa1173c133))
* **monitor:** config.yml fails open and leaves bundles unchanged (F48) ([027f41f](https://github.com/stainlexhq/stainlex/commit/027f41f30d311dcefafa74d2b939f05dce3b0112))
* **monitor:** email from Lambda, a delivered-mail spec, permanent SMTP failures (F48) ([d7f4840](https://github.com/stainlexhq/stainlex/commit/d7f4840dd9dfdd758f42478dea581608c98d72d6))
* **monitor:** email transport states only real nodemailer error codes (F48) ([e919953](https://github.com/stainlexhq/stainlex/commit/e919953c5d53670600e1c77bfcc0ea05a9c5df3b))
* **monitor:** history redacts what it copies (F48) ([7292487](https://github.com/stainlexhq/stainlex/commit/7292487a1a3b93d1b85532349979518ce7a6be00))
* **monitor:** import report wording for unrouted channels (F48) ([2d80caa](https://github.com/stainlexhq/stainlex/commit/2d80caa1e831adbf49358cb05fa20cb0f9f724e6))
* **monitor:** imported channels invent no sender and no unused channel (F48) ([51fa99d](https://github.com/stainlexhq/stainlex/commit/51fa99de71f7730610aec9bd55fda7a66ae58b22))
* **monitor:** markers never read as skipped by a condition (F48) ([68d4d55](https://github.com/stainlexhq/stainlex/commit/68d4d55a7713aaa1382ec2499428b89fae6b913b))
* **monitor:** name a missing alert secret only when it is missing (F48) ([3f92d33](https://github.com/stainlexhq/stainlex/commit/3f92d33fc1aba64703e150f15ec177dc245e7bd5))
* **monitor:** quorum sees newer claims, bounds its wait, keeps the winner's retries (F48) ([536dced](https://github.com/stainlexhq/stainlex/commit/536dcedc38d59a3b59f063d82cb11c82d4810bcd))
* **monitor:** raise the alert diagnostics the catalogue lists (F48) ([ca1e363](https://github.com/stainlexhq/stainlex/commit/ca1e363fbde13a0709e2b6385b3efbffcff04bb7))
* **monitor:** run id from the run's start time, location specs (F48) ([de36f4a](https://github.com/stainlexhq/stainlex/commit/de36f4aebd376bb6f693f575f3b1dc2e0a39e513))
* **monitor:** s3 history accepts a bare bucket; lazy S3 client (F48) ([6b13b99](https://github.com/stainlexhq/stainlex/commit/6b13b9970885c49b87aa1b5ce70c5a3f641240aa))
* **monitor:** ship the font licences with the CLI (F48) ([2caa6e1](https://github.com/stainlexhq/stainlex/commit/2caa6e145d85b3868ffa52326403ac2205cea718))
* **monitor:** the dashboard tells long outages honestly and shows alerts (F48) ([b75f7f8](https://github.com/stainlexhq/stainlex/commit/b75f7f82b235099771b465c22172413725db1835))
* **monitor:** the merged M17 run passes lint and typecheck (F48) ([6c71a7d](https://github.com/stainlexhq/stainlex/commit/6c71a7d0e49791aa09d6f5287e80a106826dd776))
* **monitor:** the SMTP URL cannot weaken TLS or timeouts (F48) ([7684156](https://github.com/stainlexhq/stainlex/commit/7684156ad7c026a5ed24037259f0aad0abd4ff0b))
* **monitor:** use variables survive a skipped condition block (F48) ([e0dae99](https://github.com/stainlexhq/stainlex/commit/e0dae994cd60a4a72cdb1e65b321623e241e9d16))
* **python:** a dead build's check-environment lock is taken over, and a wait is announced ([cd163d3](https://github.com/stainlexhq/stainlex/commit/cd163d382b81575e6f1d2f2e080f84e9acd94cf2))
* **python:** a method passes security only when the runtime keeps the option (F22, F9) ([70563fe](https://github.com/stainlexhq/stainlex/commit/70563fe8a70efecba18f2602cf9b8215591e97ba))
* **python:** exact process identity on Linux (F35) ([01e94d7](https://github.com/stainlexhq/stainlex/commit/01e94d7345b32c6656fb0fecbb52dab05c7ca4d0))
* **python:** harden the check environment lock (F35) ([cf696e9](https://github.com/stainlexhq/stainlex/commit/cf696e9e6196d9474b2ed3e1c6fc0293573579d4))
* **python:** optional security only from the root security (F22, F9) ([d64ea6c](https://github.com/stainlexhq/stainlex/commit/d64ea6c6930aaabf24cb40b63541a77f986e39e5))
* **python:** optional security sets the test key and validates no headers (F22, F9) ([7497878](https://github.com/stainlexhq/stainlex/commit/749787825ca7425099cc5ee5a23176c6a578a51a))
* **python:** process identity for the check lock (F35) ([8c94b09](https://github.com/stainlexhq/stainlex/commit/8c94b09a5c606937de2c7bbd75b3e2c19f987a94))
* **python:** read an owner's start time once (F35) ([d42a5c5](https://github.com/stainlexhq/stainlex/commit/d42a5c5d04f02e07dcf18de45183f5c546608acc))
* **python:** review findings for 1430-1435 (F22, F9, F19) ([28729db](https://github.com/stainlexhq/stainlex/commit/28729dbbd9a6db9811ff63296a72758831e1bbdb))
* **python:** share one seeded check cache per spec file (F35) ([1d032bc](https://github.com/stainlexhq/stainlex/commit/1d032bc366acade8a77e7d8e50789293fe2637c0))
* **python:** task 1382-1386 review findings (F22, F13) ([9a9ffbd](https://github.com/stainlexhq/stainlex/commit/9a9ffbd41577d6e7564e7788761d063e42b93573))
* **python:** tasks 1387-1388 review findings (F22, F13) ([5520943](https://github.com/stainlexhq/stainlex/commit/552094328b6738b1575c7d9d713961c2f670727a))
* **python:** the environment key holds the install recipe, the uv lock pins aiohttp, and specs use a temp cache ([4e96cf9](https://github.com/stainlexhq/stainlex/commit/4e96cf978a4ef21d4c8d3cddd537cd9a0cb2d851))
* **python:** the lock keeps one process start (F35) ([c84bfdf](https://github.com/stainlexhq/stainlex/commit/c84bfdffcee6d6679a91472769634e523ab151fd))
* **python:** the takeover file names its owner (F35) ([cf228cb](https://github.com/stainlexhq/stainlex/commit/cf228cbb9011f1eea094b3bb540f0c80957009eb))
* review findings for the 1372 minors (F38, F23) ([1268821](https://github.com/stainlexhq/stainlex/commit/1268821f5c82c32844872b67f0b2ee5e39877476))
* **sdk-model:** a spread nullable body names no model, and a model only such bodies name is not written (F19) ([ce13800](https://github.com/stainlexhq/stainlex/commit/ce13800cecec290526cabe207ebf43b43c3c63a8))
* **sdk-model:** scope the repeat fix to explode (F19) ([7af2eba](https://github.com/stainlexhq/stainlex/commit/7af2eba59880e3fcccdfb0a5500859c2299c4c79))
* **sdk-model:** task 1368 review findings, params sort within their location (F7) ([6b57fe1](https://github.com/stainlexhq/stainlex/commit/6b57fe1fa8e800db4ee5e87c9726128eed7c7631))
* **surface:** Go positions from the IR, specs and notes (F41) ([714541d](https://github.com/stainlexhq/stainlex/commit/714541d7e4ca3c7d4d6553b809b93749294f1c06))
* **surface:** name the optionality change (F41) ([758a234](https://github.com/stainlexhq/stainlex/commit/758a2341ad8ef49b533b837e6a2c23ad2609656f))
* **targets:** every scope-checked refusal has a row, the credentials message names its schemes, registry rows have ids ([b0489f9](https://github.com/stainlexhq/stainlex/commit/b0489f9df414872f340649a5f555fbdd1348415b))
* **targets:** the support matrix derives its targets and caveats from code ([64b93c2](https://github.com/stainlexhq/stainlex/commit/64b93c222730765bf2642a9ace9aa048c638cecc))
* task 1324 review findings (F19, F21, F22, F13) ([db60fcc](https://github.com/stainlexhq/stainlex/commit/db60fcc487432f4599852447817f44e0c951fbd4))
* **tools:** the seeded check environment names the wheelhouse without asking uv (F35) ([df92df4](https://github.com/stainlexhq/stainlex/commit/df92df45a811310a0968c5eff0c490254b3cd9c8))
* **tools:** the wiki check does not split a generated page; the targets docs folder has an index ([b3c27b1](https://github.com/stainlexhq/stainlex/commit/b3c27b10ed39a29f408218edb919d76ca907be6f))
* **typescript:** a shared model named like a resource class (F21) ([c8a70ac](https://github.com/stainlexhq/stainlex/commit/c8a70ac46fbe7c315305923441b4fc6697db65b7))
* **typescript:** declare the named object an unnamed map holds (F7, F21) ([72cb46a](https://github.com/stainlexhq/stainlex/commit/72cb46adb4ef298916e9518e83c82c723b07dc27))
* **typescript:** qualify shared aliases and nested names, reserve Shared (F21) ([76c3340](https://github.com/stainlexhq/stainlex/commit/76c33409469389f3deaa5fc1246fe761164681e6))

## [0.2.0](https://github.com/stainlexhq/stainlex/compare/v0.1.5...v0.2.0) (2026-12-18)


### Features

* **postman:** stainlex postman setup, generate and push keep a Postman collection in step with the spec ([3972576](https://github.com/stainlexhq/stainlex/commit/39725763033da35eac16552475b97576a9f46816))

## [0.1.5](https://github.com/stainlexhq/stainlex/compare/v0.1.4...v0.1.5) (2026-12-17)


### Features

* **readme:** link stainlex's site in the generated README attribution line ([db7c297](https://github.com/stainlexhq/stainlex/commit/db7c297e9d28a94eb580bd0b9d680295b3c50882))


### Bug Fixes

* **deps:** update commander to 15, jsonpath-plus to 11, croner to 11.1 and the monitor image to Node 26 ([4090673](https://github.com/stainlexhq/stainlex/commit/40906736e36c7be764ce9ceacd6b0c178dc9da67))
* **diff:** diff --breaking with no changes exits 0 on Python and Go ([4090673](https://github.com/stainlexhq/stainlex/commit/40906736e36c7be764ce9ceacd6b0c178dc9da67))

## [0.1.4](https://github.com/stainlexhq/stainlex/compare/v0.1.3...v0.1.4) (2026-12-16)


### Bug Fixes

* **adopt:** read bounded git output so adoption works on mature repositories ([0a46c2b](https://github.com/stainlexhq/stainlex/commit/0a46c2b998428dbf5d959e822532b872b5baabb1))
* **ci:** release-please dispatches the required checks and the release ([3d06321](https://github.com/stainlexhq/stainlex/commit/3d06321211a99a1c69606019ca68a0feedffa0a1))
* **conformance:** Python and Go conformance refuse cleanly from the npm package ([0a46c2b](https://github.com/stainlexhq/stainlex/commit/0a46c2b998428dbf5d959e822532b872b5baabb1))
* **diff:** diff --breaking reports only errors the baseline does not have ([0a46c2b](https://github.com/stainlexhq/stainlex/commit/0a46c2b998428dbf5d959e822532b872b5baabb1))
* **go:** end doc comments without an empty line ([0a46c2b](https://github.com/stainlexhq/stainlex/commit/0a46c2b998428dbf5d959e822532b872b5baabb1))
* **go:** write go.sum so go build works out of the box ([0a46c2b](https://github.com/stainlexhq/stainlex/commit/0a46c2b998428dbf5d959e822532b872b5baabb1))
* **typescript:** import the page item model from another resource ([0a46c2b](https://github.com/stainlexhq/stainlex/commit/0a46c2b998428dbf5d959e822532b872b5baabb1))


## [0.1.3](https://github.com/stainlexhq/stainlex/compare/v0.1.2...v0.1.3) (2026-12-15)


### Bug Fixes

* **target-go:** escape spec names in struct tags and string literals ([#12](https://github.com/stainlexhq/stainlex/issues/12))


### Performance Improvements

* **reference:** fetch each pinned source as one tarball from a release ([#3](https://github.com/stainlexhq/stainlex/issues/3))

## [0.1.2](https://github.com/stainlexhq/stainlex/compare/v0.1.1...v0.1.2) (2026-12-15)


### Bug Fixes

* **cli:** force cross-spawn 7.1.0 for CVE-2026-137199 ([cfabe5d](https://github.com/stainlexhq/stainlex/commit/cfabe5dc5ec98191492a5ef2b5fa495f36e43d38))
* **monitor:** vendor crypto-js 4.2.0 with crypto-js 3.1.2's PBKDF2 defaults ([8738cf3](https://github.com/stainlexhq/stainlex/commit/8738cf3c2d5d36982261d9f01d6aea9c1d7df62a))

## [0.1.1](https://github.com/stainlexhq/stainlex/compare/v0.1.0...v0.1.1) (2026-12-15)


### Bug Fixes

* **monitor:** read a decimal string in linear time ([d00a5d1](https://github.com/stainlexhq/stainlex/commit/d00a5d10bcf065d77edabfd9b59da42874d37b10))
* **target-typescript:** escape a quoted property key fully ([80af419](https://github.com/stainlexhq/stainlex/commit/80af419a640d2950f2653094da2c9a228fc88aa0))
* **wiki:** the release-please CHANGELOG.md is not a wiki page ([eff1a22](https://github.com/stainlexhq/stainlex/commit/eff1a22c1bf9a16cff9842d8ebf3e2c4388aa1a3))

## 0.1.0 (2026-12-15)


### Features

* **cli:** bundle the CLI into one stainlex.mjs with its assets (R1) ([982d20b](https://github.com/stainlexhq/stainlex/commit/982d20bf749514709e205b762c0e08a5aad1965d))
* **cli:** monitor setup --platform for the Lambda layer's Deno (R2) ([8e01332](https://github.com/stainlexhq/stainlex/commit/8e0133247cb170ea9380afe05c32cdd26042d7cf))
* **cli:** pack the release tarball and check it (R1) ([2b5394e](https://github.com/stainlexhq/stainlex/commit/2b5394e2276e91d7409caacbb66bde54f225c124))
* **cli:** stainlex monitor setup (R2) ([d2790cd](https://github.com/stainlexhq/stainlex/commit/d2790cde10a37b356ec281ebfc8711b7ea8cb1d8))
* **cli:** the @stainlex/cli publish manifest and shrinkwrap (R1) ([f2bbe22](https://github.com/stainlexhq/stainlex/commit/f2bbe226cb57d6e12e0704db52e9a9c9d7c26101))
* **cli:** the stainlex monitor command group (F48) ([82e9772](https://github.com/stainlexhq/stainlex/commit/82e9772091d648b3f627e503b4628a4f1c2f94a0))
* **core:** a cache directory for writable state, and conformance builds in it (R1) ([c62fb53](https://github.com/stainlexhq/stainlex/commit/c62fb53c74b5f40d544f019fe6dfaa24bb8005c2))
* **core:** Deno as a toolchain (F48, M8 716) ([bb3b5b8](https://github.com/stainlexhq/stainlex/commit/bb3b5b833a7c7bdf51285d0a964fc73e59e2048d))
* **core:** find the Deno that monitor setup wrote (R2) ([c083fc7](https://github.com/stainlexhq/stainlex/commit/c083fc79fa61634b7b61f6a0bf858b21930b44bb))
* **core:** wire the monitor (F48) ([0a7ede9](https://github.com/stainlexhq/stainlex/commit/0a7ede9567a8d4cfa6398eb2087457249c28cbc9))
* **diagnostics:** the Monitor diagnostic family (F48) ([e7b8d42](https://github.com/stainlexhq/stainlex/commit/e7b8d42b9af28d1447a872af90e9569bd0e20a4d))
* **diagnostics:** the monitor setup diagnostics (R2) ([4289ad0](https://github.com/stainlexhq/stainlex/commit/4289ad01609520642df4a3d066a8218525ba47fd))
* **diagnostics:** the serverless monitor diagnostics (F48) ([ce830f1](https://github.com/stainlexhq/stainlex/commit/ce830f12f99c443a3db66d1f8c3fe91bea910c97))
* **mock-server:** bundle Prism so its analytics never install (R1) ([216a7aa](https://github.com/stainlexhq/stainlex/commit/216a7aac30d3abc59354900893a04c16bd167de6))
* **monitor:** a use step runs another check's steps inline, with Monitor/UsedCheckUnknown and UsedCheckCycle (F48) ([09164d9](https://github.com/stainlexhq/stainlex/commit/09164d97ab913e5d756f1ded12fd477ce0252444))
* **monitor:** a use step sets variables, so an imported subtest that renames its variables runs unedited (F48) ([8718d60](https://github.com/stainlexhq/stainlex/commit/8718d608efa357e721ef1e599e049f2e596d9d47))
* **monitor:** a validator source for compiled or bundled schemas (F48) ([2559f70](https://github.com/stainlexhq/stainlex/commit/2559f70ab345f45c8cbaf809163a8eb582f4efcb))
* **monitor:** an SDK-model snapshot for bundled runners (F48) ([1b2544c](https://github.com/stainlexhq/stainlex/commit/1b2544c631ff0478dee5eb4a94739824418f2ad6))
* **monitor:** assertions and extraction (F48) ([cc175b3](https://github.com/stainlexhq/stainlex/commit/cc175b391ec2e56fee18dfcf5144ccd55bfa8b96))
* **monitor:** async state and report stores (F48) ([1a867b7](https://github.com/stainlexhq/stainlex/commit/1a867b7491003fd067b70d20941b45de9304d4cf))
* **monitor:** build Basic auth from variables at run time with request.basicAuth, and import it so (F48) ([d55a128](https://github.com/stainlexhq/stainlex/commit/d55a12892c098827969236a1a48131e8b4c7d24c))
* **monitor:** build the monitor image from the released tarball (R4) ([b358fe1](https://github.com/stainlexhq/stainlex/commit/b358fe1b71f2ac3fcd02f5f13fe7a75bff4fa969))
* **monitor:** call steps from the SDK model (F48) ([e8282a2](https://github.com/stainlexhq/stainlex/commit/e8282a2a46632acd4dd0fbd88b45a4ae71e5f1e4))
* **monitor:** Cloud Run deploy files (F48) ([98be58b](https://github.com/stainlexhq/stainlex/commit/98be58b05db569be26fd520db6e0a221660b343b))
* **monitor:** Cloud Storage state and report stores (F48) ([25f1cd9](https://github.com/stainlexhq/stainlex/commit/25f1cd9d8993f0f26e58d8a5dc0b591d3c45ad5b))
* **monitor:** compare an assertion value that is one template as a number, and import a templated equal_number (F48) ([fcecaf0](https://github.com/stainlexhq/stainlex/commit/fcecaf0d74a5c9943b1ca90e1d352c08d1f866e8))
* **monitor:** confirm the further Runscope names public exports show, and drop them from the fixture assumptions (F48) ([d82cc39](https://github.com/stainlexhq/stainlex/commit/d82cc39b0312b4ead488cba6190b291f5a80bbb1))
* **monitor:** confirm the Runscope names real exports show, and map not_empty (F48) ([2fa0a9c](https://github.com/stainlexhq/stainlex/commit/2fa0a9c360179644098fbb85a94602b7eb0eda85))
* **monitor:** convert Runscope scripts (F48) ([9ed37e1](https://github.com/stainlexhq/stainlex/commit/9ed37e16f019fe6470666d50e1499a21e41e908e))
* **monitor:** D1 state and run lease (F48) ([56627b9](https://github.com/stainlexhq/stainlex/commit/56627b9ee25f1222c05bff88516f7b53c9836444))
* **monitor:** Docker image files for the daemon (F48) ([71d9833](https://github.com/stainlexhq/stainlex/commit/71d98338b9d1594148aa08b21526067086032404))
* **monitor:** download and check the pinned Deno and every script package (R2) ([145bb4a](https://github.com/stainlexhq/stainlex/commit/145bb4a9da0e06a30edd4b3d7b9f3e10d3df333c))
* **monitor:** explain a run report (F48) ([8e82dfa](https://github.com/stainlexhq/stainlex/commit/8e82dfa3e06101585daa5bd25362c95b7b809d2a))
* **monitor:** extract the whole body with from: text, and import Runscope's response_text extraction to it (F48) ([5a1b587](https://github.com/stainlexhq/stainlex/commit/5a1b587ba6a947d6468245c2a29b931c72a1820f))
* **monitor:** generate smoke checks from the spec (F48) ([34bc753](https://github.com/stainlexhq/stainlex/commit/34bc753095ad5265a81b2376d1bc27f68241cc28))
* **monitor:** identify check requests with a stainlex user-agent and headers (F48) ([b18cc14](https://github.com/stainlexhq/stainlex/commit/b18cc14bed0b21da2fcb1a5598d8e8c1fbd96221))
* **monitor:** import a Runscope subtest as a use step, with a stub for a test not in the import (F48) ([c85c034](https://github.com/stainlexhq/stainlex/commit/c85c0341b6276d5f22e6c20b8eabaeefd987c44f))
* **monitor:** imported secrets become env references (F48) ([1c32c16](https://github.com/stainlexhq/stainlex/commit/1c32c165dc37dc32734eca6cbdf134fc51f67ee7))
* **monitor:** JUnit output for monitor run (F48) ([9f3c515](https://github.com/stainlexhq/stainlex/commit/9f3c515c7c1bc163d5bcb84656dece19dd186460))
* **monitor:** load and validate check files (F48) ([93952be](https://github.com/stainlexhq/stainlex/commit/93952bec27d598c2cf4a6ab3dc8f1d5378c94c12))
* **monitor:** map Runscope environments, schedules and integrations (F48) ([957fdcf](https://github.com/stainlexhq/stainlex/commit/957fdcf62fad3894bed7bd9acccae93a89c3b25a))
* **monitor:** map Runscope steps and assertions (F48) ([96af874](https://github.com/stainlexhq/stainlex/commit/96af874fd2a8606363945758a1b867777140ca7f))
* **monitor:** matchesSchema against the spec's response schema (F48) ([d2edfff](https://github.com/stainlexhq/stainlex/commit/d2edfff914843e3009653c52c8b7cadfd47989f7))
* **monitor:** monitor bundle for Lambda and Workers (F48) ([866c2af](https://github.com/stainlexhq/stainlex/commit/866c2afa3b9035802174def8ed80f1093c275ae2))
* **monitor:** monitor import runscope (F48) ([5c40acf](https://github.com/stainlexhq/stainlex/commit/5c40acff36f0f5cf743aa3d80f42d296919f1235))
* **monitor:** monitor init --target for serverless runners (F48) ([e43ffe4](https://github.com/stainlexhq/stainlex/commit/e43ffe4bced8ef6c143e2f2b593a96def601c6c5))
* **monitor:** monitor init for GitHub and GitLab (F48) ([01c0ada](https://github.com/stainlexhq/stainlex/commit/01c0adab45bb030c7857293090e67e2b404bf7e1))
* **monitor:** monitor run, with state and Slack (F48) ([ded4c32](https://github.com/stainlexhq/stainlex/commit/ded4c32878838dd2e1dfc3870cc9056ce58f68c0))
* **monitor:** monitor serve for Cloud Run (F48) ([d190df0](https://github.com/stainlexhq/stainlex/commit/d190df024d603c85468ce6553d85d1dd097c6290))
* **monitor:** name Runscope template functions as needing attention on import (F48) ([68f9156](https://github.com/stainlexhq/stainlex/commit/68f9156fc205d3521838490909070fa60718fc44))
* **monitor:** one run entry for every runtime (F48) ([2aff3c4](https://github.com/stainlexhq/stainlex/commit/2aff3c4612f5336b9045ec79d165cba36468781d))
* **monitor:** pull a Runscope bucket with the user's token (F48) ([c448762](https://github.com/stainlexhq/stainlex/commit/c448762030c4ae2b661ca103605f8b0624882816))
* **monitor:** read check files through a file-source port (F48) ([572f34f](https://github.com/stainlexhq/stainlex/commit/572f34f483ba9555fb365e4209736a85d18c97b3))
* **monitor:** read Runscope exports (F48) ([2fdf68c](https://github.com/stainlexhq/stainlex/commit/2fdf68cce5915e9d40c9609dbe3c02251df48d77))
* **monitor:** request steps and the step executor (F48) ([2aac30e](https://github.com/stainlexhq/stainlex/commit/2aac30e5db94e25c3dc7cadf534af7abb152e587))
* **monitor:** run state and transitions (F48) ([631dabd](https://github.com/stainlexhq/stainlex/commit/631dabd23173fcbbae53c95b5b3c887144a57be7))
* **monitor:** run step scripts in the sandbox (F48) ([15e091e](https://github.com/stainlexhq/stainlex/commit/15e091e842f3e9253ef019d5fe85420b6aa48cf2))
* **monitor:** S3 state and report stores (F48) ([08611a5](https://github.com/stainlexhq/stainlex/commit/08611a58791db983e0758815ba9ea7127ee229e2))
* **monitor:** schedules and due checks (F48) ([27f05e9](https://github.com/stainlexhq/stainlex/commit/27f05e94363bc05fab2d99ef8fb33a61621e9b15))
* **monitor:** Slack messages (F48) ([fcd4ca3](https://github.com/stainlexhq/stainlex/commit/fcd4ca39ac2c04566920b0e169b9d54a3663160e))
* **monitor:** Slack webhook delivery (F48) ([fe8364e](https://github.com/stainlexhq/stainlex/commit/fe8364eae3947f57133bdb7717461e3a6d3b068f))
* **monitor:** templates, variable scope and secret redaction (F48) ([77dae8c](https://github.com/stainlexhq/stainlex/commit/77dae8c5ee3b0b228cc12ee5a41220fe3afaa945))
* **monitor:** the @stainlex/monitor package and its placement rows (F48) ([53cde40](https://github.com/stainlexhq/stainlex/commit/53cde4034da40c7d3df216e249494a64b9c749e8))
* **monitor:** the AWS Lambda runner (F48) ([e402f0d](https://github.com/stainlexhq/stainlex/commit/e402f0d219cf8abc1e76fe18c7ef088f8a1431db))
* **monitor:** the check runner and the run report (F48) ([e074bf0](https://github.com/stainlexhq/stainlex/commit/e074bf088d65b14328ef22cb373fe48df3d181a8))
* **monitor:** the check-file format and its JSON schema (F48) ([cf4a1fe](https://github.com/stainlexhq/stainlex/commit/cf4a1fe726c33a2af338898eb40641415fed419e))
* **monitor:** the CI templates set up Deno with monitor setup (R6) ([959bfda](https://github.com/stainlexhq/stainlex/commit/959bfda015e4c143ea186a4a21686e4d8637a9be))
* **monitor:** the Cloudflare Workers runner (F48) ([ef235d9](https://github.com/stainlexhq/stainlex/commit/ef235d986e039683c703fb0974e873d4999ea375))
* **monitor:** the daemon writes a health file every pass (R4) ([edbc58a](https://github.com/stainlexhq/stainlex/commit/edbc58afb94c18df41642f38b260eb1c4ea84791))
* **monitor:** the Deno script sandbox with the Runscope shim (F48, D136) ([4550165](https://github.com/stainlexhq/stainlex/commit/455016505864f9ee8bf18ef7b7d19af3297c5785))
* **monitor:** the deploy templates use the published image (R4) ([badc063](https://github.com/stainlexhq/stainlex/commit/badc063d2076cb0910d60a357cc8d14d4e483865))
* **monitor:** the HTTP requester and timer adapters (F48) ([fcfb98f](https://github.com/stainlexhq/stainlex/commit/fcfb98f770e6bd1fa2a5b2d1700ac2b15273d95f))
* **monitor:** the image healthcheck reads the daemon health file (R4) ([4375288](https://github.com/stainlexhq/stainlex/commit/4375288a9003e507956250f3be9a8620d4852006))
* **monitor:** the monitor daemon (F48) ([ad78b31](https://github.com/stainlexhq/stainlex/commit/ad78b3192c8ff7c481d91e96e01ea8ff83a8df90))
* **monitor:** the monitor run walking skeleton (F48) ([64064e5](https://github.com/stainlexhq/stainlex/commit/64064e5916a53ad49e676dcf555bb5dc32168e03))
* **monitor:** the monitor-runners package and its runtime builds (F48) ([248423b](https://github.com/stainlexhq/stainlex/commit/248423b80249556effbd1002eb6ca30bb67a5792))
* **monitor:** the Runscope import report (F48) ([e09d194](https://github.com/stainlexhq/stainlex/commit/e09d194161c53f9676c0e1aaed98ee2719b89004))
* **monitor:** the SAM template for the Lambda runner (F48) ([9da7e6c](https://github.com/stainlexhq/stainlex/commit/9da7e6cc3683f454c53c08e86c7c6685796c68b9))
* **monitor:** wrangler config and D1 schema for the Workers runner (F48) ([9e05707](https://github.com/stainlexhq/stainlex/commit/9e05707cbdb7324ba7388a9f2134cfc4be417acd))
* **monitor:** write check files deterministically (F48) ([df0ae75](https://github.com/stainlexhq/stainlex/commit/df0ae75c3486c18c0c3688e2cb8e4b3b43a41ce4))
* **tools:** an offline Deno and script-library seed (F48, M8 717) ([7f07a31](https://github.com/stainlexhq/stainlex/commit/7f07a31ae2f3cf1e0cff9ecf578cee0257920337))


### Bug Fixes

* **ci:** a re-run refuses a release asset that differs (R5) ([ec4e195](https://github.com/stainlexhq/stainlex/commit/ec4e1956637f4e1cd1f93e7cce288b6b5c476f4b))
* **ci:** pin the build images and sign only the tested layers (R5) ([230ad2b](https://github.com/stainlexhq/stainlex/commit/230ad2ba14fd6461c16ff47d3e69732c9db022bb))
* **ci:** the seeded Deno lives where the specs look (R2) ([504e7b9](https://github.com/stainlexhq/stainlex/commit/504e7b90b947392bbf7e55b3009cf1821fdbaa81))
* **cli:** a closed reader keeps the run's exit code; mark the other required --target flags (F42) ([c3c9ec6](https://github.com/stainlexhq/stainlex/commit/c3c9ec673261ccdb080e5d9769199c4b74b70fcf))
* **cli:** a shrinkwrap npm honours (R1) ([aacc753](https://github.com/stainlexhq/stainlex/commit/aacc75300a97a245d92be5dda25e00f0807542ad))
* **cli:** exit quietly with 0 when the stdout reader closes early ([a44711f](https://github.com/stainlexhq/stainlex/commit/a44711fd478ce1dcadc5310b68f6e125e701e040))
* **cli:** explicit dry-run reporting for monitor writes (F48) ([e83c0b9](https://github.com/stainlexhq/stainlex/commit/e83c0b94c154413e47a230a2082905d26c6b4f52))
* **cli:** migrate's next steps point at stainlex adopt, which exists now ([75aa06b](https://github.com/stainlexhq/stainlex/commit/75aa06bcc722ec3e3f500a46e8e46a004c498e77))
* **cli:** monitor import runscope refuses to run with no export file and no --bucket ([5240d3c](https://github.com/stainlexhq/stainlex/commit/5240d3c75254490b859f5ffc3bc5cd0f2da68bb3))
* **cli:** monitor init without --target is a prefixed usage error, marked required in help ([5c97a57](https://github.com/stainlexhq/stainlex/commit/5c97a57c9abf2b545c1a2376de6ae5649e8d9555))
* **cli:** monitor setup announces every URL first, without its query (R2) ([5c93c7f](https://github.com/stainlexhq/stainlex/commit/5c93c7fa6296eb5f3633945ed4696e0bf7a9f6bd))
* **cli:** one npm locator and a wider secret scan for the tarball (R1) ([60c271e](https://github.com/stainlexhq/stainlex/commit/60c271e929c66b1953b4abcfa4395de5e43f7724))
* **cli:** publish the workspace status document in schema --result ([e260c53](https://github.com/stainlexhq/stainlex/commit/e260c530f3fe9bb869ab342924c934acd5011919))
* **cli:** refuse a missing monitor check directory as a usage error (exit 2) ([36c46c0](https://github.com/stainlexhq/stainlex/commit/36c46c0ec131b5f6d7c039a00988411119fd818f))
* **cli:** the secret scan catches a PEM key in a JSON string (R1) ([1c60249](https://github.com/stainlexhq/stainlex/commit/1c6024969214a26517f69c98a7c5acfa5f65423b))
* **core:** resolve a relative STAINLEX_CACHE_DIR (R1) ([88a7972](https://github.com/stainlexhq/stainlex/commit/88a7972444a4829b5fc3ff76d16bb0c59761095b))
* **docs:** align the monitor agent guide with the merged commands (F48) ([85ba226](https://github.com/stainlexhq/stainlex/commit/85ba226715bcf3dd087fe53fe285333ea04fafb7))
* **mock-server:** the shipped Prism lives inside the bundle tree (R1) ([0ca8694](https://github.com/stainlexhq/stainlex/commit/0ca86944866d561f89b945f826df90263fb4f944))
* **monitor:** a generate-skip diagnostic and full output paths (F48) ([2d402fc](https://github.com/stainlexhq/stainlex/commit/2d402fcc639d934ad5ff2f849c5276ac3712185d))
* **monitor:** a registry URL keeps its query when setup adds the trailing slash (R2) ([b4c597b](https://github.com/stainlexhq/stainlex/commit/b4c597b0a11ecf165be99843e9c251cb0aa91c60))
* **monitor:** a sandbox temp-file failure fails the step, never the run (R2) ([1874b6d](https://github.com/stainlexhq/stainlex/commit/1874b6d35551b91079a1960b4b451b0877b51b45))
* **monitor:** a stub check fails as a placeholder, the report leads with the fix that works, and the fixtures use neutral content (F48) ([b59bd28](https://github.com/stainlexhq/stainlex/commit/b59bd28fcd8b21a22e1707df80d2ffcf527c3da9))
* **monitor:** bundle only Linux Deno, never a literal secret (F48) ([f7ba7da](https://github.com/stainlexhq/stainlex/commit/f7ba7da4cd893523c542cf85b7ad6daeb0fa2212))
* **monitor:** CloudFormation-safe parameter IDs in the SAM template (F48) ([2512ef1](https://github.com/stainlexhq/stainlex/commit/2512ef1b80b7453ba49f6a2cb76350d4b6e47f35))
* **monitor:** compare a number in the response with a text equals value as numbers, and revert the template coercion (F48) ([39890b9](https://github.com/stainlexhq/stainlex/commit/39890b9068caab7597d19c297cfe5b03f8a1f242))
* **monitor:** conditional JSON fidelity, full sentinel scan, real expected trees (F48) ([25a8074](https://github.com/stainlexhq/stainlex/commit/25a80748b64ff0f479e22b83e048dbf191b6175b))
* **monitor:** D1 schema safe for statement splitting (F48) ([6552e61](https://github.com/stainlexhq/stainlex/commit/6552e616bfd84fa3ea3d46967b7b5855cf44a9c0))
* **monitor:** D1 state in the file store's bytes, one serialiser (F48) ([592b775](https://github.com/stainlexhq/stainlex/commit/592b7757a35cad5889c2f744261eb3a7474bc263))
* **monitor:** deploy-script names never collide with env names (F48) ([950cd7b](https://github.com/stainlexhq/stainlex/commit/950cd7bd4a6686661b929eff393bd3d9f341928c))
* **monitor:** do not count Deno start-up against the script time limit (F48) ([d2f6218](https://github.com/stainlexhq/stainlex/commit/d2f6218c0c782cbd585f67c8cb6f9c158838fab0))
* **monitor:** escape env values in script source (F48) ([292d38e](https://github.com/stainlexhq/stainlex/commit/292d38e3b8312dcd9acc5324baa61121e506ab74))
* **monitor:** exact daemon schedule, one overlap count, survive a failed pass (F48) ([90ad033](https://github.com/stainlexhq/stainlex/commit/90ad033d8675354d4f97317a090d21660ac22090))
* **monitor:** exempt header values only inside headers, list them for review, refuse https downgrades (F48) ([22db4e8](https://github.com/stainlexhq/stainlex/commit/22db4e802ea60ac3f77604e2c8a57ceb560cd147))
* **monitor:** fill Scripts passed from step script counts (F48) ([0490061](https://github.com/stainlexhq/stainlex/commit/0490061b9799e3e050d30614042c6b10960faac4))
* **monitor:** fold relative check paths and keep the spec UTF-8 (F48) ([5905a4b](https://github.com/stainlexhq/stainlex/commit/5905a4b4f36098bc2c04fbc91dfd01eed4a79711))
* **monitor:** follow redirects only to the check's hosts, whole-ms timings, and document Deno outside the checkout ([f45066d](https://github.com/stainlexhq/stainlex/commit/f45066d3cdb0cb1ebc9cc8ba3c58680a5859a010))
* **monitor:** GCS stores answer instead of rejecting, one serialiser (F48) ([b14522a](https://github.com/stainlexhq/stainlex/commit/b14522a25d15a68078a5982bd9e4e787fd4cbbde))
* **monitor:** GitLab keeps caching the whole .stainlex folder (R6) ([cafb838](https://github.com/stainlexhq/stainlex/commit/cafb838f192e4173080505c23fafe232fec97244))
* **monitor:** grade a subtest whose target is not in the import manual, and say how to include it (F48) ([d95cc55](https://github.com/stainlexhq/stainlex/commit/d95cc550450cb2b0fba937ca365a421ad56fe0f7))
* **monitor:** grade an import by whether it runs unedited: template functions manual, a nameless extraction with changes (F48) ([6b29cf5](https://github.com/stainlexhq/stainlex/commit/6b29cf54d325b6f9ea0251f9bd0168f6dfbc6288))
* **monitor:** grade converted scripts with changes (F48) ([8da3083](https://github.com/stainlexhq/stainlex/commit/8da30832db91f8a4d8cc8f829a4fe461dfca5fbe))
* **monitor:** grade imports by U-5 fidelity, attention by action (F48) ([d6d9141](https://github.com/stainlexhq/stainlex/commit/d6d91418b5f81b6f38524443e9b88ce9d15044c0))
* **monitor:** head the fidelity column Manual, not Needs attention (F48) ([7b6b91c](https://github.com/stainlexhq/stainlex/commit/7b6b91c03e4560bffd5c2100d9813ff1fd7bd6b2))
* **monitor:** import a numeric-looking value of an ordered comparison as a number (F48) ([82867d2](https://github.com/stainlexhq/stainlex/commit/82867d27a9145529571a0875087334d8f83d757e))
* **monitor:** import into the monitors layout with baseUrl, and pass env vars in the CI workflow (F48) ([6789176](https://github.com/stainlexhq/stainlex/commit/678917627fc4e0634b7bf273c2fe1d282a8bf23f))
* **monitor:** keep check names as join keys, guard relative base URLs, refuse unknown environments ([28a42b9](https://github.com/stainlexhq/stainlex/commit/28a42b97befb2c84001c3a1c6a548f5fa48f092b))
* **monitor:** keep names seen only in a converter fixture or hand-written files UNCONFIRMED (F48) ([e444651](https://github.com/stainlexhq/stainlex/commit/e4446518c3e8da3c37cda82f5f98f3ace5bceed7))
* **monitor:** keep only the servers of the spec in the snapshot (F48) ([2e8c1b2](https://github.com/stainlexhq/stainlex/commit/2e8c1b2f19ea983efe8da191c0ce5fca954ab81b))
* **monitor:** keep the run entry's error and its no-Node check honest (F48) ([4357e4b](https://github.com/stainlexhq/stainlex/commit/4357e4b5166e2001a4ee354b044eae682df7ca35))
* **monitor:** lead the subtest-target fix with the step that works, and mark automatic linking UNCONFIRMED (F48) ([b015fa3](https://github.com/stainlexhq/stainlex/commit/b015fa3df93b638639b52f3ffeaf7af3a651ec00))
* **monitor:** list an unused subtest environment as UNCONFIRMED, correct the equals docs, and type the spec files (F48) ([54f61f7](https://github.com/stainlexhq/stainlex/commit/54f61f7c82963e86a5914751182d6ef6c9e6a485))
* **monitor:** list only regular files in the node file source (F48) ([5e0843b](https://github.com/stainlexhq/stainlex/commit/5e0843ba815eae4bfafbc9e5b353ba6ee56ed0c2))
* **monitor:** map signal exits in the sandbox spec runner and seed Deno in CI (F48) ([928f840](https://github.com/stainlexhq/stainlex/commit/928f840a5d5728de89f9f36864dc9490c649ad6a))
* **monitor:** monitor serve reports a failed run and never sticks (F48) ([1ef5e4b](https://github.com/stainlexhq/stainlex/commit/1ef5e4ba559b1600176d59fcbb453af481bee9c8))
* **monitor:** mount the Deno layer at /opt on Lambda (F48) ([3668ed6](https://github.com/stainlexhq/stainlex/commit/3668ed66368ac65a311eb5614a38ee1927f3ecca))
* **monitor:** move every key-named value to env, as base did (the maintainer's ruling) (F48) ([0ad913b](https://github.com/stainlexhq/stainlex/commit/0ad913b27d9e1de69e3e5f0d2697118eb1507cad))
* **monitor:** move every occurrence of a secret and widen the scan (F48) ([bb13dda](https://github.com/stainlexhq/stainlex/commit/bb13dda7560ac3e7f090be398953491f532e7fed))
* **monitor:** move form-body secrets, name secrets bucket-wide, keep duplicate names, unwrap the Runscope envelope ([6fba883](https://github.com/stainlexhq/stainlex/commit/6fba883c2c6cf31686e8cd688210fddfe1f77fb0))
* **monitor:** move only credential-shaped values to env on a Runscope import (F48) ([a9a361c](https://github.com/stainlexhq/stainlex/commit/a9a361ca3c80509464fdfda8d08577c86198a731))
* **monitor:** name every missing variable in explain from one shared message format (F48) ([fd2f62f](https://github.com/stainlexhq/stainlex/commit/fd2f62f527ac7a7038c38d49233fd02081ff2e57))
* **monitor:** name the real R2 bucket on the card, one copy of the runner constants (F48) ([77c286d](https://github.com/stainlexhq/stainlex/commit/77c286da9cb48d7f10f1690a0d48ccc6d940fe2a))
* **monitor:** name the report-file code and document store rejection (F48) ([8f3a23e](https://github.com/stainlexhq/stainlex/commit/8f3a23eb306f28cbdae9fc2a482cccee05c7ddef))
* **monitor:** never render a failed check green in JUnit (F48) ([ad3cecb](https://github.com/stainlexhq/stainlex/commit/ad3cecbb33a91e58be97c8b78f541cfc165f4098))
* **monitor:** never treat well-known header values as secrets by entropy (F48) ([385e40e](https://github.com/stainlexhq/stainlex/commit/385e40e0b772f3315f71e3b524e331ca811d2cd2))
* **monitor:** one name per imported check and full output paths (F48) ([283e34f](https://github.com/stainlexhq/stainlex/commit/283e34f1142e4ae1f7fc1ac2e303bea9479f442e))
* **monitor:** one state serialiser that never echoes the body (F48) ([83117b7](https://github.com/stainlexhq/stainlex/commit/83117b743800a88ecdbf1b035cda8683cc05bcec))
* **monitor:** only Deno's own package-load error reads as out-of-lock (R2) ([8df3fa6](https://github.com/stainlexhq/stainlex/commit/8df3fa6fe05495f460da2178d08d1c33d36b64e7))
* **monitor:** parameter IDs never empty or clashing in the SAM template (F48) ([7ae32a6](https://github.com/stainlexhq/stainlex/commit/7ae32a6b0b01ca6cef4b7f02abdd04ecf3f05a2a))
* **monitor:** pin the daemon image to linux/amd64 (F48) ([3e19a2f](https://github.com/stainlexhq/stainlex/commit/3e19a2faed89b862c274b651a873d658120dfa58))
* **monitor:** pin the image base by digest (R4) ([c2cccb8](https://github.com/stainlexhq/stainlex/commit/c2cccb86fe9cee8b73614a712377c9c9107cb6df))
* **monitor:** pre-flight the environment's env refs and enforce the check deadline (F48) ([9e7b782](https://github.com/stainlexhq/stainlex/commit/9e7b78209f8616cf0d001b91499fee638bb8ad48))
* **monitor:** print a failed matchesSchema as its schema error (R6) ([b4e1157](https://github.com/stainlexhq/stainlex/commit/b4e115710c4836b68c3f9b76b953203fd76eb4f1))
* **monitor:** re-save the D1 interface comments as UTF-8 (F48) ([1042b54](https://github.com/stainlexhq/stainlex/commit/1042b54f99bed840e08cec9e416546b96010d9b3))
* **monitor:** read import numbers by the runner's rule and ordered set, and grade a templated equal_number with changes (F48) ([6e8a0a2](https://github.com/stainlexhq/stainlex/commit/6e8a0a23c5b926916f5a60ad2588aed6c0aff1c2))
* **monitor:** read real Runscope export shapes: string version, null values, string scripts (F48) ([49fbd5b](https://github.com/stainlexhq/stainlex/commit/49fbd5bde540801790a5d4a12c198766c1ec29c6))
* **monitor:** read the shapes public Runscope exports add, and grade an in-range pause exact (F48) ([c21eb6e](https://github.com/stainlexhq/stainlex/commit/c21eb6e82bc1e0bac45252a299cbf505db562cdc))
* **monitor:** record Runscope API assumptions and register its codes (F48) ([0d59359](https://github.com/stainlexhq/stainlex/commit/0d59359856272385a621ccad6050eaed1d1ada73))
* **monitor:** recovery tests, repo-relative edit links, safe report file (F48) ([67641d8](https://github.com/stainlexhq/stainlex/commit/67641d8154fd70b167eea485ea5284b28ec6a44a))
* **monitor:** redact and escape each Slack string as built (F48) ([d6bf738](https://github.com/stainlexhq/stainlex/commit/d6bf738f5c2e6373c92b0d09f75c5da20110593f))
* **monitor:** redact assertion texts before capping (F48) ([4168ea2](https://github.com/stainlexhq/stainlex/commit/4168ea27eb1661a97e5748bb0d8b96315e2bcec6))
* **monitor:** redact encoded echoes of secrets in one pass (F48) ([e099392](https://github.com/stainlexhq/stainlex/commit/e099392083422eb29ca1377fe2b65d1c23b65d61))
* **monitor:** refuse a bundle the runner would skip, never crash on a missing source (F48) ([c862a89](https://github.com/stainlexhq/stainlex/commit/c862a895fe9e4e68ee489b3ae6e5f9b5fc9e754f))
* **monitor:** refuse conflicting init targets and harden the template slots (F48) ([8c6f01e](https://github.com/stainlexhq/stainlex/commit/8c6f01eac94f1e9a61eabecef2f10f0bd97d6251))
* **monitor:** refuse header and json assertions or extractions that cannot be evaluated (F48) ([5f1baf0](https://github.com/stainlexhq/stainlex/commit/5f1baf07ca125bbbf139acaaa44438d2bcb94a99))
* **monitor:** refuse variables off a use step, merge a used check's own variables, and cover the use failure paths (F48) ([10b77d5](https://github.com/stainlexhq/stainlex/commit/10b77d56456f70505cf61088feb5fcada3afb5bb))
* **monitor:** remove the dead NotBuilt exception and name monitor daemon in the jsonl refusal ([bd856a3](https://github.com/stainlexhq/stainlex/commit/bd856a3b6b581819dee0653403f6bd3d7a3bceb1))
* **monitor:** report a subtest's environment only when it does not use the caller's (F48) ([b99970a](https://github.com/stainlexhq/stainlex/commit/b99970aca1defd89568692acb401573b0ffe53d5))
* **monitor:** restore secret detection to at least base strength, and plant the review's probes in the gate (F48) ([687499f](https://github.com/stainlexhq/stainlex/commit/687499f257296156590ebb6f28d7f311433b7c3e))
* **monitor:** restore the ellipsis and scope the schema translator (F48) ([4487c1b](https://github.com/stainlexhq/stainlex/commit/4487c1b778cb7928538d5826e4094a8ac0114842))
* **monitor:** scan bundled requires and export only the handler (F48) ([ceaa32e](https://github.com/stainlexhq/stainlex/commit/ceaa32eb5d0019b3e027d56b7c13d429eab6a884))
* **monitor:** scripts run against the pinned lock setup cached (R2) ([3ff45ed](https://github.com/stainlexhq/stainlex/commit/3ff45ed5d490ec16ac9294544174152010d4e102))
* **monitor:** scripts use the registry setup cached against (R2) ([988b48f](https://github.com/stainlexhq/stainlex/commit/988b48ff0c58570dbaddc6bb741d9960d48c2c1a))
* **monitor:** setup honours the user's registry, release URL and Deno directory (R2) ([a092f01](https://github.com/stainlexhq/stainlex/commit/a092f01aa44b3bddb39862511d9b84c2d0b338cd))
* **monitor:** setup refuses any Deno directory it cannot read (R2) ([4e6650b](https://github.com/stainlexhq/stainlex/commit/4e6650b4dd80fcb90ccc24a757494861cb5da4d2))
* **monitor:** shard the monitor e2e spec in CI and restore § in comments (F48) ([e95102c](https://github.com/stainlexhq/stainlex/commit/e95102c41366d70844c103ca4e1fa6a3429e4f75))
* **monitor:** share the one SpecPointerService (F48) ([21c6d47](https://github.com/stainlexhq/stainlex/commit/21c6d47c0e75c31e869a16832e6f1901f0e9620d))
* **monitor:** skip the state write only when the state could not be read (F48) ([686b9a8](https://github.com/stainlexhq/stainlex/commit/686b9a837515c57be23299cf8ea481587a26deb7))
* **monitor:** test auth wins, per-integration Slack webhooks, record pause rows (F48) ([bc125d7](https://github.com/stainlexhq/stainlex/commit/bc125d7b79a7d4b00c5ac69345655c68117f1576))
* **monitor:** the CI templates cache the Deno that setup fetched (R6) ([b5f1c5f](https://github.com/stainlexhq/stainlex/commit/b5f1c5f1c4e409b1f41645f0bbe9d48e1e9ea76a))
* **monitor:** the Cloud Run template turns off the daemon healthcheck (R4) ([40c47eb](https://github.com/stainlexhq/stainlex/commit/40c47eb873e2bdc73394b512d62c725bc9870652))
* **monitor:** the image installs the exact shrinkwrapped tree (R4) ([b0537d0](https://github.com/stainlexhq/stainlex/commit/b0537d0b85bfdbeaebca636d24aeb6d22b161a30))
* **monitor:** the image keeps the package and the health script apart (R4) ([da998f2](https://github.com/stainlexhq/stainlex/commit/da998f2f117316167a3d59d0dc271252db9b7d2f))
* **monitor:** the literal-secret warning covers bodies, URLs, with payloads, scripts and environments (F48) ([e8c83ea](https://github.com/stainlexhq/stainlex/commit/e8c83ea75f6acc7d8f869b54d78bbf465f8f7c50))
* **monitor:** the recorded registry never holds credentials (R2) ([180366f](https://github.com/stainlexhq/stainlex/commit/180366ff1b6a67e38dfa990784433503b36111b9))
* **monitor:** the Runscope reader narrows once and walks typed records (F48) ([944f455](https://github.com/stainlexhq/stainlex/commit/944f4556cca3cc7b8b2cf00ee7676bebbf95444d))
* **monitor:** the Workers scan sees Node globals through globalThis (F48) ([264498e](https://github.com/stainlexhq/stainlex/commit/264498e86d0abcca281011d9ea7853b20516c63b))
* **monitor:** tokenize the Workers scan so no Node code hides (F48) ([746e2c0](https://github.com/stainlexhq/stainlex/commit/746e2c0dc36943262c29d049e26eaae0e137eb32))
* **monitor:** translate OpenAPI keywords for Ajv and surface schema diagnostics (F48) ([693f3f9](https://github.com/stainlexhq/stainlex/commit/693f3f9bbd5ef9531c676b009b2ebc7ff2f8d9ca))
* **monitor:** treat pwd, passwd, passphrase and credential names as secret (F48) ([1d34a66](https://github.com/stainlexhq/stainlex/commit/1d34a661a548243175ac8e6b527b8afc49a8e61d))
* **monitor:** typed refusal for a racing existing file, exact parent-path check (F48) ([acb80fd](https://github.com/stainlexhq/stainlex/commit/acb80fd1c42f5d3b8167a202433f9e74ce671465))
* **monitor:** validate the registry once and announce it correctly (R2) ([8acfea4](https://github.com/stainlexhq/stainlex/commit/8acfea46ea0822dfa703380af250a784643d1d5c))
* **openapi,monitor-runners:** share one specPointerService instance so the serverless bundles keep M17's built-once rule ([89f05f5](https://github.com/stainlexhq/stainlex/commit/89f05f5526bbc74d3c5fe94c9599ce318a00c349))
* **release:** keep only the locked version of each Deno packument (R3) ([ff1f764](https://github.com/stainlexhq/stainlex/commit/ff1f7644311d450e2d57bb16e364ebe8f6cbc1c8))
* **release:** seed the exact shrinkwrapped tree (R3) ([f02511d](https://github.com/stainlexhq/stainlex/commit/f02511d3540b22be56c777b305040cd969c9a30a))
* **tools:** harden the Deno zip reader and clear stale seed markers (F48) ([7c90811](https://github.com/stainlexhq/stainlex/commit/7c90811992de12087f2d30e591d8fb2aff81b16b))
* **tools:** the npm README is not a wiki page (R1) ([9d5d96c](https://github.com/stainlexhq/stainlex/commit/9d5d96cb2dce473956a2c6f2bb44d0e425c4b6a5))
* **tools:** the wiki check skips the packed release folder (R1) ([4d35ba2](https://github.com/stainlexhq/stainlex/commit/4d35ba2c3feab4a240213d4d7fab20e3f3def621))
