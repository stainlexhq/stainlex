---
title: What's new in the next release
description: "The next release of stainlex: the status page comes over from Instatus too, with its history and its confirmed subscribers."
order: 12
group: Reference
---

# What's new in the next release

This release is not out yet.

## Move from Instatus

The status page can now import a page from Instatus, as it does from Atlassian Statuspage. Give the admin an API key, or run `stainlex status import instatus` on the server. It shows first what comes over and what stays there, and changes nothing.

- **It brings** settings, logo, components and groups, the uptime of the last 90 days, incidents and maintenances with all updates, postmortems, templates, and confirmed subscribers with what they chose.
- **Only what your public page shows comes over.** Private incidents, hidden components, and postmortems and maintenances that are not found on the public page stay at Instatus. The report says so.
- **One question is about all subscribers:** Instatus does not say who was added without being asked. You keep them, or ask them first.
- **Instatus does not say who has left.** Nobody can tell who left before the first import. A later import takes out who is missing there, and nobody when there is a doubt.
- **Old links to incidents at your own domain** still lead to them.

The key is used in memory and never stored. No outside person has reviewed the security of the status page yet.

[Move from Instatus](quickstarts/migrate-from-instatus.md) has the steps.
